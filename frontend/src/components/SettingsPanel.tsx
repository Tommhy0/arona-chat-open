import { useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  SYSTEM_PROMPT_TIMEZONE_OPTIONS,
  type AiModel,
  type AiProvider,
  type AiProviderProtocol,
  type AppUiMode,
  type ChatGenerationSettings,
  type LogLevel,
  type ModelOption,
  type ProviderTestResult,
  type ReasoningEffort,
  type ServiceTier,
  type UsageSummary,
  type UserLimitsStatus,
  type UserProfile,
  type Workspace,
} from "@arona-chat/shared";
import {
  BarChart2,
  Bot,
  CheckCircle2,
  Download,
  Edit2,
  Eye,
  EyeOff,
  FolderOpen,
  KeyRound,
  LogOut,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  UserRound,
  Zap,
} from "lucide-react";
import type { AdminUser } from "../store/useStore";
import { ACCOUNT_OR_PROFILE_URL, BUILD_HASH, BUILD_TIME, DESKTOP_DATA_DIR, IS_DESKTOP_APP, openDesktopDataDir } from "../config";
import { PROVIDER_PRESETS, PROVIDER_PROTOCOL_OPTIONS, type ProviderPreset } from "../constants/providerPresets";
import { BaConfirmDialog, BaDialog } from "./BaDialog";
import { SenseiAvatar } from "./PersonaAvatar";

type SettingsTab = "profile" | "appearance" | "model" | "providers" | "users" | "usage" | "advanced";

type ProfileUpdatePayload = {
  username?: string;
  avatar_key?: string | null;
  dynamic_background?: boolean;
  theme?: "standard" | "ethereal-light" | "ethereal-dark";
  ui_mode?: AppUiMode;
  arona_bubble_style?: "none" | "border";
  ethereal_streaming_style?: "typewriter" | "buffered";
  send_shortcut?: "ctrl_enter" | "enter";
  conversation_library_enabled?: boolean;
  persona_idle_actions_enabled?: boolean;
};

type UpstreamModelOption = {
  id: string;
  name: string;
  pricing?: { prompt?: number; input?: number; completion?: number; output?: number };
};

type SettingsPanelProps = {
  open: boolean;
  backendBuildHash: string;
  backendBuildTime: string;
  instanceId: string;
  schemaVersion: number;
  profile: UserProfile | null;
  usage: UsageSummary | null;
  sessionUsage: { total_tokens: number; total_cost_usd: number };
  dailyUsage: UsageSummary | null;
  dailyUsageDate: string | null;
  userLimits: UserLimitsStatus | null;
  models: ModelOption[];
  selectedModel: string;
  titleModel: string;
  chatSettings: ChatGenerationSettings;
  logLevel: LogLevel;
  systemPromptTimezone: string;
  showArchivedSessions: boolean;
  workspaces: Workspace[];
  activeWorkspaceId: string | null;
  loading: boolean;
  onClose: () => void;
  onSaveProfile: (payload: ProfileUpdatePayload) => Promise<void>;
  onUploadAvatar: (file: File) => Promise<void>;
  onSelectModel: (model: string) => Promise<void>;
  onSetTitleModel: (model: string) => Promise<void>;
  onSaveChatSettings: (payload: Partial<ChatGenerationSettings>) => Promise<void>;
  onSetLogLevel: (level: LogLevel) => Promise<void>;
  onSetSystemPromptTimezone: (timezone: string) => Promise<void>;
  onSetShowArchivedSessions: (show: boolean) => Promise<void>;
  onCreateWorkspace: (name: string) => Promise<void>;
  onRenameWorkspace: (workspaceId: string, name: string) => Promise<void>;
  onArchiveWorkspace: (workspaceId: string, archived?: boolean) => Promise<void>;
  onActivateWorkspace: (workspaceId: string) => Promise<void>;
  onSyncUsage: () => Promise<void>;
  aiProviders: AiProvider[];
  aiProvidersLoading: boolean;
  aiModels: AiModel[];
  aiModelsLoading: boolean;
  encryptionKeyReady: boolean;
  isAdmin: boolean;
  canManageAi: boolean;
  limitsEnabled: boolean;
  adminUsers: AdminUser[];
  adminUsersLoading: boolean;
  onCreateAiProvider: (payload: {
    name: string;
    endpoint: string;
    api_key: string;
    protocol?: AiProviderProtocol;
    visibility?: string;
  }) => Promise<void>;
  onUpdateAiProvider: (
    id: string,
    payload: { name?: string; endpoint?: string; api_key?: string; protocol?: AiProviderProtocol; visibility?: string },
  ) => Promise<void>;
  onDeleteAiProvider: (id: string) => Promise<void>;
  onTestAiProvider: (payload: {
    provider_id?: string;
    endpoint?: string;
    api_key?: string;
    protocol?: AiProviderProtocol;
  }) => Promise<ProviderTestResult>;
  onCreateAiModel: (payload: {
    provider_id: string;
    model_id: string;
    name: string;
    input_usd_per_million?: number;
    output_usd_per_million?: number;
  }) => Promise<void>;
  onUpdateAiModel: (id: string, payload: Partial<AiModel>) => Promise<void>;
  onDeleteAiModel: (id: string) => Promise<void>;
  onFetchUpstreamModels: (providerId?: string) => Promise<{ data: UpstreamModelOption[] }>;
  onRefreshAdminUsers: () => Promise<void>;
  onUpdateUserPermissions: (
    userId: string,
    payload: { can_manage_ai?: boolean; can_view_all_users?: boolean },
  ) => Promise<void>;
  onUpdateUserBudget: (
    userId: string,
    payload: { daily_budget_enabled?: boolean; daily_budget_usd?: number },
  ) => Promise<void>;
  onLogout?: () => Promise<void>;
};

const formatUsd = (value: number): string => `$${Number(value || 0).toFixed(6)}`;
const getCurrentUtcDate = (): string => new Date().toISOString().slice(0, 10);
const formatBuildTime = (timeRaw: string): string => {
  if (!timeRaw) return "未知";
  const parsed = new Date(timeRaw);
  return Number.isFinite(parsed.getTime()) ? parsed.toLocaleString("zh-CN") : timeRaw;
};

const PROTOCOL_BADGE_LABEL: Record<string, string> = {
  auto: "自动识别",
  "openai-chat": "OpenAI Chat",
  "openai-responses": "Responses API",
  anthropic: "Anthropic 原生",
  gemini: "Gemini 原生",
  "azure-openai": "Azure OpenAI",
};

const TAB_SUBTITLES: Record<SettingsTab, string> = {
  profile: "管理个人资料、发送快捷键、时区与工作区",
  appearance: "切换大互动版 / 原版界面模式、主题配色、消息边框与角色动作",
  model: "切换当前对话模型、自动命名模型、推理强度、预算与联网搜索",
  providers: "一键预设主流大模型 API 密钥，测试连通性并拉取模型",
  users: "管理员权限委派、每日限额与全员调用概览",
  usage: "查看当前会话、每日配额、Token 消耗与各模型账单明细",
  advanced: "附件压缩、载荷传输格式、数据校准与系统信息",
};

type ConfirmActionState =
  | { kind: "delete-provider"; provider: AiProvider }
  | { kind: "delete-model"; model: AiModel }
  | { kind: "sync-usage" }
  | null;

export const SettingsPanel = ({
  open,
  backendBuildHash,
  backendBuildTime,
  instanceId,
  schemaVersion,
  profile,
  usage,
  sessionUsage,
  dailyUsage,
  dailyUsageDate,
  userLimits,
  models,
  selectedModel,
  titleModel,
  chatSettings,
  logLevel,
  systemPromptTimezone,
  showArchivedSessions,
  workspaces,
  activeWorkspaceId,
  loading,
  onClose,
  onSaveProfile,
  onUploadAvatar,
  onSelectModel,
  onSetTitleModel,
  onSaveChatSettings,
  onSetLogLevel,
  onSetSystemPromptTimezone,
  onSetShowArchivedSessions,
  onCreateWorkspace,
  onRenameWorkspace,
  onArchiveWorkspace,
  onActivateWorkspace,
  onSyncUsage,
  aiProviders,
  aiModels,
  encryptionKeyReady,
  isAdmin,
  canManageAi,
  limitsEnabled,
  adminUsers,
  adminUsersLoading,
  onCreateAiProvider,
  onUpdateAiProvider,
  onDeleteAiProvider,
  onTestAiProvider,
  onCreateAiModel,
  onUpdateAiModel,
  onDeleteAiModel,
  onFetchUpstreamModels,
  onRefreshAdminUsers,
  onUpdateUserPermissions,
  onUpdateUserBudget,
  onLogout,
}: SettingsPanelProps) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>("profile");
  const [narrowTabs, setNarrowTabs] = useState(() => window.matchMedia("(max-width: 520px)").matches);
  const paneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (paneRef.current) {
      paneRef.current.scrollTop = 0;
    }
  }, [activeTab, open]);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 520px)");
    const change = () => setNarrowTabs(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);

  // Profile & preferences state
  const [username, setUsername] = useState(profile?.username ?? "");
  const [dynamicBackground, setDynamicBackground] = useState(profile?.dynamic_background ?? true);
  const [personaIdleActionsEnabled, setPersonaIdleActionsEnabled] = useState(
    profile?.persona_idle_actions_enabled ?? true,
  );
  const [sendShortcut, setSendShortcut] = useState<"ctrl_enter" | "enter">(profile?.send_shortcut ?? "ctrl_enter");
  const [conversationLibraryEnabled, setConversationLibraryEnabled] = useState(profile?.conversation_library_enabled ?? true);
  const [activeModelOption, setActiveModelOption] = useState(selectedModel);
  const [updatingActiveModel, setUpdatingActiveModel] = useState(false);
  const [titleModelOption, setTitleModelOption] = useState(titleModel);
  const [serviceTier, setServiceTier] = useState<ServiceTier>(chatSettings.service_tier);
  const [reasoningEffort, setReasoningEffort] = useState<ReasoningEffort>(chatSettings.reasoning_effort);
  const [maxOutputTokens, setMaxOutputTokens] = useState(String(chatSettings.max_output_tokens));
  const [dailyBudgetUsd, setDailyBudgetUsd] = useState(String(chatSettings.daily_budget_usd));
  const [temporaryDailyBudgetUsd, setTemporaryDailyBudgetUsd] = useState(
    chatSettings.temporary_daily_budget_usd === null ? "" : String(chatSettings.temporary_daily_budget_usd),
  );
  const [dailyBudgetEnabled, setDailyBudgetEnabled] = useState(chatSettings.daily_budget_enabled ?? true);
  const [webSearchEnabled, setWebSearchEnabled] = useState(chatSettings.web_search_enabled);
  const [webSearchMaxResults, setWebSearchMaxResults] = useState(String(chatSettings.web_search_max_results));
  const [attachmentMode, setAttachmentMode] = useState<"url" | "base64">(chatSettings.attachment_mode || "url");
  const [disableMaxOutputTokens, setDisableMaxOutputTokens] = useState(chatSettings.disable_max_output_tokens ?? false);
  const [textFileExtractionMode, setTextFileExtractionMode] = useState<"xml" | "url">(chatSettings.text_file_extraction_mode || "xml");
  const [imageCompressionEnabled, setImageCompressionEnabled] = useState(chatSettings.image_compression_enabled ?? true);
  const [imageMaxDimension, setImageMaxDimension] = useState(String(chatSettings.image_max_dimension ?? 2048));
  const [logLevelOption, setLogLevelOption] = useState<LogLevel>(logLevel);
  const [timezoneOption, setTimezoneOption] = useState(systemPromptTimezone);
  const [showArchivedOption, setShowArchivedOption] = useState(showArchivedSessions);
  const [newWorkspaceName, setNewWorkspaceName] = useState("");
  const [renameWsTarget, setRenameWsTarget] = useState<Workspace | null>(null);
  const [renameWsInput, setRenameWsInput] = useState("");

  // Provider & Model state
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [providerForm, setProviderForm] = useState<{
    name: string;
    endpoint: string;
    api_key: string;
    protocol: AiProviderProtocol;
    visibility: string;
  }>({ name: "", endpoint: "", api_key: "", protocol: "auto", visibility: "private" });
  const [showAddApiKey, setShowAddApiKey] = useState(false);
  const [testingAddProvider, setTestingAddProvider] = useState(false);
  const [addTestResult, setAddTestResult] = useState<ProviderTestResult | null>(null);
  const [savingProvider, setSavingProvider] = useState(false);

  const [editingProviderId, setEditingProviderId] = useState<string | null>(null);
  const [editProviderForm, setEditProviderForm] = useState<{
    name: string;
    endpoint: string;
    api_key: string;
    protocol: AiProviderProtocol;
    visibility: string;
  }>({ name: "", endpoint: "", api_key: "", protocol: "auto", visibility: "private" });
  const [showEditApiKey, setShowEditApiKey] = useState(false);

  const [providerTestResults, setProviderTestResults] = useState<Record<string, ProviderTestResult>>({});
  const [testingProviderId, setTestingProviderId] = useState<string | null>(null);

  const [modelForm, setModelForm] = useState({ provider_id: "", model_id: "", name: "", input: "0", output: "0" });
  const [upstreamModels, setUpstreamModels] = useState<UpstreamModelOption[]>([]);
  const [upstreamLoading, setUpstreamLoading] = useState(false);
  const [upstreamError, setUpstreamError] = useState<string | null>(null);
  const [modelSearch, setModelSearch] = useState("");
  const [confirmAction, setConfirmAction] = useState<ConfirmActionState>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  useEffect(() => {
    setUsername(profile?.username ?? "");
    setDynamicBackground(profile?.dynamic_background ?? true);
    setPersonaIdleActionsEnabled(profile?.persona_idle_actions_enabled ?? true);
    setSendShortcut(profile?.send_shortcut ?? "ctrl_enter");
    setConversationLibraryEnabled(profile?.conversation_library_enabled ?? true);
  }, [
    profile?.username,
    profile?.dynamic_background,
    profile?.persona_idle_actions_enabled,
    profile?.send_shortcut,
    profile?.conversation_library_enabled,
  ]);

  useEffect(() => {
    setActiveModelOption(selectedModel);
  }, [selectedModel]);

  useEffect(() => {
    setTitleModelOption(titleModel);
  }, [titleModel]);

  useEffect(() => {
    setServiceTier(chatSettings.service_tier);
    setReasoningEffort(chatSettings.reasoning_effort);
    setMaxOutputTokens(String(chatSettings.max_output_tokens));
    setDailyBudgetUsd(String(chatSettings.daily_budget_usd));
    setTemporaryDailyBudgetUsd(
      chatSettings.temporary_daily_budget_usd === null ? "" : String(chatSettings.temporary_daily_budget_usd),
    );
    setDailyBudgetEnabled(chatSettings.daily_budget_enabled ?? true);
    setWebSearchEnabled(chatSettings.web_search_enabled);
    setWebSearchMaxResults(String(chatSettings.web_search_max_results));
    setAttachmentMode(chatSettings.attachment_mode || "url");
    setDisableMaxOutputTokens(chatSettings.disable_max_output_tokens ?? false);
    setTextFileExtractionMode(chatSettings.text_file_extraction_mode || "xml");
    setImageCompressionEnabled(chatSettings.image_compression_enabled ?? true);
    setImageMaxDimension(String(chatSettings.image_max_dimension ?? 2048));
  }, [chatSettings]);

  useEffect(() => {
    setLogLevelOption(logLevel);
  }, [logLevel]);

  useEffect(() => {
    setTimezoneOption(systemPromptTimezone);
  }, [systemPromptTimezone]);

  useEffect(() => {
    setShowArchivedOption(showArchivedSessions);
  }, [showArchivedSessions]);

  useEffect(() => {
    if (activeTab === "users" && isAdmin) {
      void onRefreshAdminUsers();
    }
  }, [activeTab, isAdmin, onRefreshAdminUsers]);

  const editableProviders = useMemo(
    () => aiProviders.filter((p) => (p.is_built_in ? false : canManageAi || p.owner_id === instanceId)),
    [aiProviders, canManageAi, instanceId],
  );

  // Auto-select first editable provider if modelForm.provider_id is empty
  useEffect(() => {
    if (!modelForm.provider_id && editableProviders.length > 0) {
      setModelForm((prev) => ({ ...prev, provider_id: editableProviders[0].id }));
    }
  }, [editableProviders, modelForm.provider_id]);

  const activePreset = useMemo<ProviderPreset | null>(
    () => PROVIDER_PRESETS.find((item) => item.id === activePresetId) ?? null,
    [activePresetId],
  );

  const selectedProviderForModel = useMemo(
    () => aiProviders.find((p) => p.id === modelForm.provider_id) ?? null,
    [aiProviders, modelForm.provider_id],
  );

  const matchedSampleModels = useMemo(() => {
    if (selectedProviderForModel) {
      const ep = selectedProviderForModel.endpoint.toLowerCase();
      const matched = PROVIDER_PRESETS.find(
        (preset) =>
          ep.includes(new URL(preset.endpoint.replace("YOUR_RESOURCE", "x")).hostname.split(".").slice(-2).join(".")) ||
          selectedProviderForModel.name.toLowerCase().includes(preset.id),
      );
      if (matched) return matched.sampleModels;
    }
    return activePreset?.sampleModels ?? [];
  }, [selectedProviderForModel, activePreset]);

  const sortedModels = useMemo(() => {
    const current = models.find((item) => item.id === selectedModel);
    const rest = models.filter((item) => item.id !== selectedModel);
    return current ? [current, ...rest] : models;
  }, [models, selectedModel]);

  const titleModelOptions = useMemo(() => {
    if (sortedModels.some((item) => item.id === titleModelOption)) {
      return sortedModels;
    }
    return [{ id: titleModelOption, name: titleModelOption, pricing: null }, ...sortedModels];
  }, [sortedModels, titleModelOption]);

  const filteredUpstreamModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return upstreamModels.slice(0, 80);
    return upstreamModels
      .filter((m) => (m.id || "").toLowerCase().includes(q) || (m.name || "").toLowerCase().includes(q))
      .slice(0, 80);
  }, [upstreamModels, modelSearch]);

  const usageDate = dailyUsageDate ?? getCurrentUtcDate();
  const temporaryDailyBudgetActive = chatSettings.temporary_daily_budget_usd !== null;
  const usageBudgetUsd = Number(
    temporaryDailyBudgetActive ? chatSettings.temporary_daily_budget_usd : (chatSettings.daily_budget_usd ?? 0),
  );
  const usageSpentUsd = Number(dailyUsage?.total_cost_usd ?? 0);
  const usageRemainingUsd = Math.max(0, usageBudgetUsd - usageSpentUsd);
  const usageProgressPercent =
    usageBudgetUsd > 0 ? Math.min(100, Math.max(0, Number(((usageSpentUsd / usageBudgetUsd) * 100).toFixed(1)))) : 0;
  const usageRows = usage?.by_model ?? [];

  const tabs: Array<{ id: SettingsTab; label: string; icon: ReactNode }> = [
    { id: "profile", label: "资料与空间", icon: <UserRound size={16} aria-hidden="true" /> },
    { id: "appearance", label: "界面外观", icon: <Palette size={16} aria-hidden="true" /> },
    { id: "model", label: "模型与生成", icon: <Bot size={16} aria-hidden="true" /> },
    { id: "providers", label: "API 与厂商", icon: <KeyRound size={16} aria-hidden="true" /> },
    ...(isAdmin ? [{ id: "users" as SettingsTab, label: "用户管理", icon: <ShieldAlert size={16} aria-hidden="true" /> }] : []),
    { id: "usage", label: "用量统计", icon: <BarChart2 size={16} aria-hidden="true" /> },
    { id: "advanced", label: "高级与数据", icon: <Settings2 size={16} aria-hidden="true" /> },
  ];

  const applyPreset = (preset: ProviderPreset) => {
    setActivePresetId(preset.id);
    setProviderForm((prev) => ({
      ...prev,
      name: preset.name,
      endpoint: preset.endpoint,
      protocol: preset.protocol,
    }));
    setAddTestResult(null);
  };

  const isLoopbackEndpoint = (endpoint: string): boolean => {
    try {
      const u = new URL(endpoint.trim());
      return u.hostname === "127.0.0.1" || u.hostname === "localhost" || u.hostname === "[::1]";
    } catch {
      return false;
    }
  };

  const canKeylessProvider = IS_DESKTOP_APP && isLoopbackEndpoint(providerForm.endpoint);

  const handleTestAddForm = async () => {
    if (!providerForm.endpoint.trim() || (!providerForm.api_key.trim() && !canKeylessProvider)) return;
    setTestingAddProvider(true);
    setAddTestResult(null);
    try {
      const result = await onTestAiProvider({
        endpoint: providerForm.endpoint.trim(),
        api_key: providerForm.api_key.trim(),
        protocol: providerForm.protocol,
      });
      setAddTestResult(result);
      if (result.models && result.models.length > 0) {
        setUpstreamModels(result.models);
      }
    } catch (error) {
      setAddTestResult({
        ok: false,
        protocol: providerForm.protocol === "auto" ? "openai-chat" : providerForm.protocol,
        resolved_endpoint: providerForm.endpoint.trim(),
        error: error instanceof Error ? error.message : "测试连接失败。",
      });
    } finally {
      setTestingAddProvider(false);
    }
  };

  const handleTestSavedProvider = async (provider: AiProvider) => {
    setTestingProviderId(provider.id);
    try {
      const result = await onTestAiProvider({ provider_id: provider.id });
      setProviderTestResults((prev) => ({ ...prev, [provider.id]: result }));
      if (result.models && result.models.length > 0) {
        setUpstreamModels(result.models);
      }
    } catch (error) {
      setProviderTestResults((prev) => ({
        ...prev,
        [provider.id]: {
          ok: false,
          protocol: provider.protocol && provider.protocol !== "auto" ? provider.protocol : "openai-chat",
          resolved_endpoint: provider.endpoint,
          error: error instanceof Error ? error.message : "连接失败。",
        },
      }));
    } finally {
      setTestingProviderId((curr) => (curr === provider.id ? null : curr));
    }
  };

  const handleFetchModelsForProvider = async (providerId?: string) => {
    if (providerId) {
      setModelForm((prev) => ({ ...prev, provider_id: providerId }));
    }
    setUpstreamLoading(true);
    setUpstreamError(null);
    try {
      const res = await onFetchUpstreamModels(providerId || modelForm.provider_id || undefined);
      setUpstreamModels(res.data || []);
      if (!res.data || res.data.length === 0) {
        setUpstreamError("该接口未返回模型列表，可点击下方常用模型快捷填入或手动填写模型 ID。");
      }
    } catch (error) {
      setUpstreamError(error instanceof Error ? error.message : "拉取模型列表失败。");
    } finally {
      setUpstreamLoading(false);
    }
  };

  const handleRenameWorkspaceSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!renameWsTarget) return;
    const next = renameWsInput.trim();
    if (!next || next === renameWsTarget.name) {
      setRenameWsTarget(null);
      return;
    }
    await onRenameWorkspace(renameWsTarget.id, next);
    setRenameWsTarget(null);
  };

  const currentTheme = profile?.theme || "ethereal-light";
  const currentUiMode: AppUiMode = profile?.ui_mode === "classic" ? "classic" : "interactive";
  const buildTimeText = formatBuildTime(BUILD_TIME);
  const backendTimeText = formatBuildTime(backendBuildTime?.trim() || "");

  return (
    <>
      <BaDialog
        open={open}
        wide
        className="arona-settings-dialog"
        title="设置"
        subtitle={TAB_SUBTITLES[activeTab]}
        closeLabel="关闭设置"
        onClose={onClose}
        footer={
          <>
            <div className="arona-settings-build">
              <span>前端 {BUILD_HASH} · {buildTimeText}</span>
              <span>后端 {backendBuildHash?.trim() || "preview"} · {backendTimeText}</span>
            </div>
            <button type="button" className="ba-button ba-button--accent" onClick={onClose}>
              完成
            </button>
          </>
        }
      >
        <div className="ba-options arona-options">
          <nav
            className="ba-options-nav"
            aria-label="设置分类"
            role="tablist"
            aria-orientation={narrowTabs ? "horizontal" : "vertical"}
            onKeyDown={(event) => {
              const previous = narrowTabs ? "ArrowLeft" : "ArrowUp";
              const next = narrowTabs ? "ArrowRight" : "ArrowDown";
              if (![previous, next, "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const index = tabs.findIndex((tab) => tab.id === activeTab);
              const target =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? tabs.length - 1
                    : (index + (event.key === previous ? -1 : 1) + tabs.length) % tabs.length;
              setActiveTab(tabs[target].id);
              const button = event.currentTarget.querySelector<HTMLButtonElement>(`#ba-settings-tab-${tabs[target].id}`);
              button?.focus();
              button?.scrollIntoView({ block: "nearest", inline: "nearest" });
            }}
          >
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`ba-settings-tab-${tab.id}`}
                aria-selected={activeTab === tab.id}
                aria-controls="ba-settings-panel"
                tabIndex={activeTab === tab.id ? 0 : -1}
                className="ba-options-tab"
                onClick={() => setActiveTab(tab.id)}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            ))}
            <svg className="ba-motifs" viewBox="0 0 88 18" aria-hidden="true" focusable="false">
              <use href="/ba-next/navigation.svg#motifs" />
            </svg>
          </nav>

          <div
            ref={paneRef}
            className="ba-options-pane"
            id="ba-settings-panel"
            role="tabpanel"
            aria-labelledby={`ba-settings-tab-${activeTab}`}
            tabIndex={0}
          >
            <div className="ba-options-panel">
              {/* ───────── PROFILE & WORKSPACES ───────── */}
              {activeTab === "profile" && (
                <>
                  <section className="ba-option-group">
                    <h3 className="ba-option-title">老师资料</h3>
                    <div className="arona-profile-row">
                      <SenseiAvatar
                        avatarUrl={profile?.avatar_url}
                        alt="用户头像"
                        className="arona-profile-avatar"
                      />
                      <div className="arona-profile-actions">
                        <label className="ba-button ba-button--secondary ba-button--flat ba-button--sm arona-upload-btn">
                          <input
                            type="file"
                            className="arona-sr-only"
                            accept="image/*"
                            onChange={(event) => {
                              const file = event.target.files?.[0];
                              if (file) void onUploadAvatar(file);
                              event.currentTarget.value = "";
                            }}
                          />
                          <Upload size={14} aria-hidden="true" />
                          <span>更换头像</span>
                        </label>
                        {ACCOUNT_OR_PROFILE_URL ? (
                          <a
                            href={ACCOUNT_OR_PROFILE_URL}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="ba-button ba-button--white ba-button--flat ba-button--sm"
                          >
                            账号主页
                          </a>
                        ) : null}
                      </div>
                    </div>

                    <label className="ba-field">
                      <span>称呼 / 昵称</span>
                      <input
                        className="ba-input"
                        value={username}
                        placeholder="留空或填「老师」时保持默认称呼"
                        onChange={(event) => setUsername(event.target.value)}
                        onBlur={() => {
                          const trimmed = username.trim();
                          setUsername(trimmed);
                          if (trimmed !== (profile?.username ?? "")) {
                            void onSaveProfile({ username: trimmed });
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") e.currentTarget.blur();
                        }}
                        maxLength={40}
                      />
                    </label>
                    <p className="ba-help">
                      填写个性化昵称后，阿罗娜与普拉娜会在适当场合参考你的称呼；保持默认「Sensei / 老师」则按原版称呼「老师」。
                    </p>
                  </section>

                  <section className="ba-option-group">
                    <h3 className="ba-option-title">交互与时区</h3>
                    <div className="ba-field">
                      <span>发送消息快捷键</span>
                      <div className="ba-option-choices" role="radiogroup" aria-label="发送快捷键">
                        <label className="ba-radio">
                          <input
                            type="radio"
                            name="send-shortcut"
                            checked={sendShortcut === "ctrl_enter"}
                            onChange={() => {
                              setSendShortcut("ctrl_enter");
                              void onSaveProfile({ send_shortcut: "ctrl_enter" });
                            }}
                          />
                          <span>Ctrl / ⌘ + Enter 发送（Enter 换行）</span>
                        </label>
                        <label className="ba-radio">
                          <input
                            type="radio"
                            name="send-shortcut"
                            checked={sendShortcut === "enter"}
                            onChange={() => {
                              setSendShortcut("enter");
                              void onSaveProfile({ send_shortcut: "enter" });
                            }}
                          />
                          <span>Enter 发送（Shift + Enter 换行）</span>
                        </label>
                      </div>
                    </div>

                    <div className="ba-setting-row">
                      <div className="ba-setting-row__label">
                        <strong>对话内启用资料库引用</strong>
                        <small>在输入框回形针菜单中直接附加已上传的常用资料文件。</small>
                      </div>
                      <label className="ba-switch">
                        <input
                          type="checkbox"
                          checked={conversationLibraryEnabled}
                          onChange={(event) => {
                            const val = event.target.checked;
                            setConversationLibraryEnabled(val);
                            void onSaveProfile({ conversation_library_enabled: val });
                          }}
                        />
                      </label>
                    </div>

                    <div className="ba-setting-row">
                      <div className="ba-setting-row__label">
                        <strong>显示已归档会话</strong>
                        <small>在左侧历史会话列表中包含已归档的旧记录。</small>
                      </div>
                      <label className="ba-switch">
                        <input
                          type="checkbox"
                          checked={showArchivedOption}
                          onChange={(event) => {
                            const val = event.target.checked;
                            setShowArchivedOption(val);
                            void onSetShowArchivedSessions(val);
                          }}
                        />
                      </label>
                    </div>

                    <label className="ba-field">
                      <span>系统提示词参考时区</span>
                      <select
                        className="ba-input"
                        value={timezoneOption}
                        onChange={(event) => {
                          const val = event.target.value;
                          setTimezoneOption(val);
                          void onSetSystemPromptTimezone(val);
                        }}
                      >
                        {SYSTEM_PROMPT_TIMEZONE_OPTIONS.map((item) => (
                          <option key={item.value} value={item.value}>
                            {item.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </section>

                  <section className="ba-option-group">
                    <h3 className="ba-option-title">工作区管理</h3>
                    <div className="arona-inline-form">
                      <input
                        className="ba-input"
                        value={newWorkspaceName}
                        onChange={(event) => setNewWorkspaceName(event.target.value)}
                        placeholder="新建工作区名称，例如：工作、学习、代码"
                        maxLength={60}
                      />
                      <button
                        type="button"
                        className="ba-button"
                        disabled={loading || newWorkspaceName.trim().length === 0}
                        onClick={() => {
                          void onCreateWorkspace(newWorkspaceName.trim());
                          setNewWorkspaceName("");
                        }}
                      >
                        <Plus size={15} aria-hidden="true" />
                        <span>创建</span>
                      </button>
                    </div>

                    {workspaces.length === 0 ? (
                      <div className="ba-content-empty" style={{ marginTop: "0.75rem" }}>
                        暂无工作区。
                      </div>
                    ) : (
                      <ul className="ba-content-list">
                        {workspaces.map((workspace) => {
                          const isActive = workspace.id === activeWorkspaceId;
                          const isArchived = Boolean(workspace.archived_at);
                          return (
                            <li key={workspace.id} className="ba-content-row ba-content-row--accent arona-compact-row">
                              <div className="ba-content-row__body">
                                <h3>{workspace.name}</h3>
                                <div className="ba-content-row__meta">
                                  <span className={isActive ? "ba-tag" : "arona-soft-tag"}>
                                    {isArchived ? "已归档" : isActive ? "当前激活" : "可用"}
                                  </span>
                                </div>
                              </div>
                              <div className="arona-row-actions">
                                {!isArchived ? (
                                  <button
                                    type="button"
                                    className="ba-button ba-button--flat ba-button--sm"
                                    disabled={isActive}
                                    onClick={() => void onActivateWorkspace(workspace.id)}
                                  >
                                    {isActive ? "使用中" : "切换"}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="ba-button ba-button--secondary ba-button--flat ba-button--sm"
                                    onClick={() => void onArchiveWorkspace(workspace.id, false)}
                                  >
                                    恢复
                                  </button>
                                )}
                                <button
                                  type="button"
                                  className="ba-button ba-button--white ba-button--flat ba-button--sm"
                                  onClick={() => {
                                    setRenameWsTarget(workspace);
                                    setRenameWsInput(workspace.name);
                                  }}
                                >
                                  重命名
                                </button>
                                {!isArchived ? (
                                  <button
                                    type="button"
                                    className="ba-button ba-button--outline ba-button--sm"
                                    disabled={isActive}
                                    onClick={() => void onArchiveWorkspace(workspace.id, true)}
                                  >
                                    归档
                                  </button>
                                ) : null}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>
                </>
              )}

              {/* ───────── APPEARANCE ───────── */}
              {activeTab === "appearance" && (
                <>
                  <section className="ba-option-group">
                    <h3 className="ba-option-title">界面模式</h3>
                    <div className="arona-uimode-grid" role="radiogroup" aria-label="界面模式">
                      <label className="ba-radio ba-radio--card" data-ui-mode-choice="interactive">
                        <input
                          type="radio"
                          name="ba-ui-mode"
                          value="interactive"
                          checked={currentUiMode === "interactive"}
                          onChange={() => void onSaveProfile({ ui_mode: "interactive" })}
                        />
                        <span className="ba-check__text">
                          <strong>大互动版（推荐）</strong>
                          <small>
                            在聊天主体区放大展示动态阿罗娜与普拉娜，回复气泡自然从当前角色引出，空闲时支持对话框上方安全区来回跑动。
                          </small>
                        </span>
                      </label>
                      <label className="ba-radio ba-radio--card" data-ui-mode-choice="classic">
                        <input
                          type="radio"
                          name="ba-ui-mode"
                          value="classic"
                          checked={currentUiMode === "classic"}
                          onChange={() => void onSaveProfile({ ui_mode: "classic" })}
                        />
                        <span className="ba-check__text">
                          <strong>原版</strong>
                          <small>
                            角色常驻在顶部紧凑动态小窗，聊天气泡保持经典静态头像与传统阅读排版。
                          </small>
                        </span>
                      </label>
                    </div>
                    <p className="ba-help">
                      切换界面模式仅改变展示布局，不会更改当前模型、人设、对话历史或正在进行的流式回复。
                    </p>
                  </section>

                  <section className="ba-option-group">
                    <h3 className="ba-option-title">界面风格模式</h3>
                    <div className="arona-theme-grid" role="radiogroup" aria-label="界面风格">
                      <label className="ba-radio ba-radio--card">
                        <input
                          type="radio"
                          name="ba-theme-mode"
                          checked={currentTheme === "ethereal-light"}
                          onChange={() => void onSaveProfile({ theme: "ethereal-light" })}
                        />
                        <span className="ba-check__text">
                          <strong>BA 清爽浅色（推荐）</strong>
                          <small>官方浅天蓝几何网格底纹与高对比纯白卡片。</small>
                        </span>
                      </label>
                      <label className="ba-radio ba-radio--card">
                        <input
                          type="radio"
                          name="ba-theme-mode"
                          checked={currentTheme === "standard"}
                          onChange={() => void onSaveProfile({ theme: "standard" })}
                        />
                        <span className="ba-check__text">
                          <strong>BA 经典消息卡片</strong>
                          <small>保留天蓝描边与分明气泡层级的经典样式。</small>
                        </span>
                      </label>
                      <label className="ba-radio ba-radio--card">
                        <input
                          type="radio"
                          name="ba-theme-mode"
                          checked={currentTheme === "ethereal-dark"}
                          onChange={() => void onSaveProfile({ theme: "ethereal-dark" })}
                        />
                        <span className="ba-check__text">
                          <strong>什亭夜航深蓝</strong>
                          <small>低眩光深藏青与天蓝配色，夜间阅读更舒适。</small>
                        </span>
                      </label>
                    </div>
                  </section>

                  <section className="ba-option-group">
                    <h3 className="ba-option-title">消息样式与动态背景</h3>
                    <div className="ba-field">
                      <span>助手消息边框</span>
                      <div className="ba-option-choices" role="radiogroup" aria-label="助手消息边框">
                        <label className="ba-radio">
                          <input
                            type="radio"
                            name="bubble-style"
                            checked={(profile?.arona_bubble_style || "border") === "border"}
                            onChange={() => void onSaveProfile({ arona_bubble_style: "border" })}
                          />
                          <span>显示天蓝左侧边与白色卡片（推荐）</span>
                        </label>
                        <label className="ba-radio">
                          <input
                            type="radio"
                            name="bubble-style"
                            checked={profile?.arona_bubble_style === "none"}
                            onChange={() => void onSaveProfile({ arona_bubble_style: "none" })}
                          />
                          <span>极简无框排布</span>
                        </label>
                      </div>
                    </div>

                    <div className="ba-field">
                      <span>流式渲染节奏</span>
                      <div className="ba-option-choices" role="radiogroup" aria-label="流式渲染节奏">
                        <label className="ba-radio">
                          <input
                            type="radio"
                            name="stream-style"
                            checked={(profile?.ethereal_streaming_style || "buffered") === "buffered"}
                            onChange={() => void onSaveProfile({ ethereal_streaming_style: "buffered" })}
                          />
                          <span>平滑缓冲（默认）</span>
                        </label>
                        <label className="ba-radio">
                          <input
                            type="radio"
                            name="stream-style"
                            checked={profile?.ethereal_streaming_style === "typewriter"}
                            onChange={() => void onSaveProfile({ ethereal_streaming_style: "typewriter" })}
                          />
                          <span>经典逐字推进</span>
                        </label>
                      </div>
                    </div>

                    <div className="ba-setting-row">
                      <div className="ba-setting-row__label">
                        <strong>动态几何背景光层</strong>
                        <small>仅背景两层斜光以反相节奏缓动，细网格与正文始终保持静止。</small>
                      </div>
                      <label className="ba-switch">
                        <input
                          type="checkbox"
                          checked={dynamicBackground}
                          onChange={(event) => {
                            const next = event.target.checked;
                            setDynamicBackground(next);
                            void onSaveProfile({ dynamic_background: next });
                          }}
                        />
                      </label>
                    </div>

                    <div className="ba-setting-row">
                      <div className="ba-setting-row__label">
                        <strong>常驻角色随机闲置动作</strong>
                        <small>空闲时随机播放来回跑动、打盹、喝草莓牛奶、静坐发呆、双人互动与粒子瞬移；输入或发送时自动中断，不调用模型。</small>
                      </div>
                      <label className="ba-switch">
                        <input
                          type="checkbox"
                          checked={personaIdleActionsEnabled}
                          onChange={(event) => {
                            const next = event.target.checked;
                            setPersonaIdleActionsEnabled(next);
                            void onSaveProfile({ persona_idle_actions_enabled: next });
                          }}
                        />
                      </label>
                    </div>
                  </section>
                </>
              )}

              {/* ───────── MODEL & GENERATION ───────── */}
              {activeTab === "model" && (
                <>
                  <section className="ba-option-group">
                    <h3 className="ba-option-title">当前对话模型与标题模型</h3>
                    <label className="ba-field">
                      <span>当前对话模型</span>
                      <select
                        className="ba-input"
                        aria-label="当前对话模型"
                        value={activeModelOption}
                        disabled={loading || updatingActiveModel || sortedModels.length === 0}
                        onChange={async (event) => {
                          const val = event.target.value;
                          setActiveModelOption(val);
                          setUpdatingActiveModel(true);
                          try {
                            await onSelectModel(val);
                          } finally {
                            setUpdatingActiveModel(false);
                          }
                        }}
                      >
                        {sortedModels.length === 0 ? (
                          <option value={activeModelOption}>{activeModelOption || "尚未配置模型"}</option>
                        ) : null}
                        {sortedModels.map((item) => (
                          <option key={`active-${item.id}`} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="ba-field">
                      <span>自动命名标题模型</span>
                      <select
                        className="ba-input"
                        value={titleModelOption}
                        onChange={(event) => {
                          const val = event.target.value;
                          setTitleModelOption(val);
                          void onSetTitleModel(val);
                        }}
                      >
                        {titleModelOptions.map((item) => (
                          <option key={`title-${item.id}`} value={item.id}>
                            {item.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="ba-option-note arona-model-settings-note">
                      <span>
                        当前已启用 <strong>{models.length}</strong> 个可用模型。如需添加 API 密钥或拉取更多上游模型，请前往「API 与厂商」页签。
                      </span>
                      <button
                        type="button"
                        className="ba-button ba-button--secondary ba-button--flat ba-button--sm"
                        onClick={() => setActiveTab("providers")}
                      >
                        管理 API 与厂商
                      </button>
                    </div>
                  </section>

                  <section className="ba-option-group">
                    <h3 className="ba-option-title">推理与输出参数</h3>
                    <div className="arona-form-grid-2">
                      <label className="ba-field">
                        <span>内部推理强度 (Reasoning Effort)</span>
                        <select
                          className="ba-input"
                          value={reasoningEffort}
                          onChange={(event) => {
                            const val = event.target.value as ReasoningEffort;
                            setReasoningEffort(val);
                            void onSaveChatSettings({ reasoning_effort: val });
                          }}
                        >
                          <option value="default">默认（不额外传参）</option>
                          <option value="minimal">minimal（极轻）</option>
                          <option value="low">low（较低）</option>
                          <option value="medium">medium（均衡）</option>
                          <option value="high">high（深度）</option>
                          <option value="xhigh">xhigh（最高）</option>
                        </select>
                      </label>

                      <label className="ba-field">
                        <span>最大输出 Token 上限</span>
                        <input
                          type="number"
                          className="ba-input"
                          min={1}
                          max={64000}
                          value={maxOutputTokens}
                          onChange={(event) => setMaxOutputTokens(event.target.value)}
                          onBlur={() => {
                            const val = Number(maxOutputTokens);
                            if (Number.isFinite(val) && val > 0 && val !== chatSettings.max_output_tokens) {
                              void onSaveChatSettings({ max_output_tokens: val });
                            }
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                          }}
                        />
                      </label>
                    </div>
                    <p className="ba-help">
                      所有模型的思考过程（含开源模型思考标签）均默认屏蔽，仅展示最终答复。
                    </p>

                    <label className="ba-field">
                      <span>OpenRouter 服务等级 (仅 OpenRouter 生效)</span>
                      <select
                        className="ba-input"
                        value={serviceTier}
                        onChange={(event) => {
                          const val = event.target.value as ServiceTier;
                          setServiceTier(val);
                          void onSaveChatSettings({ service_tier: val });
                        }}
                      >
                        <option value="default">default (1.0x 标准)</option>
                        <option value="flex">flex (0.5x 经济)</option>
                        <option value="priority">priority (2.5x 优先)</option>
                      </select>
                    </label>
                    <p className="ba-help">
                      对 OpenAI / Anthropic / Gemini / DeepSeek 等其他直连厂商会自动过滤 OpenRouter 专属字段，防止 400 报错。
                    </p>
                  </section>

                  <section className="ba-option-group">
                    <h3 className="ba-option-title">联网搜索与预算上限</h3>
                    <div className="ba-setting-row">
                      <div className="ba-setting-row__label">
                        <strong>启用联网搜索工具</strong>
                        <small>允许阿罗娜与普拉娜在需要实时信息时调用检索工具。</small>
                      </div>
                      <label className="ba-switch">
                        <input
                          type="checkbox"
                          checked={webSearchEnabled}
                          onChange={(event) => {
                            const val = event.target.checked;
                            setWebSearchEnabled(val);
                            void onSaveChatSettings({ web_search_enabled: val });
                          }}
                        />
                      </label>
                    </div>

                    <label className="ba-field">
                      <span>单次搜索最大结果条数</span>
                      <input
                        type="number"
                        className="ba-input"
                        min={1}
                        max={25}
                        disabled={!webSearchEnabled}
                        value={webSearchMaxResults}
                        onChange={(event) => setWebSearchMaxResults(event.target.value)}
                        onBlur={() => {
                          const val = Number(webSearchMaxResults);
                          if (Number.isFinite(val) && val >= 1 && val <= 25 && val !== chatSettings.web_search_max_results) {
                            void onSaveChatSettings({ web_search_max_results: val });
                          }
                        }}
                      />
                    </label>

                    <div className="ba-setting-row">
                      <div className="ba-setting-row__label">
                        <strong>每日预算保护（仅管理员可开关）</strong>
                        <small>超过当日预算后拦截内置模型请求，避免意外超额消费。</small>
                      </div>
                      <label className="ba-switch">
                        <input
                          type="checkbox"
                          checked={dailyBudgetEnabled}
                          disabled={!isAdmin}
                          onChange={(event) => {
                            const val = event.target.checked;
                            setDailyBudgetEnabled(val);
                            void onSaveChatSettings({ daily_budget_enabled: val });
                          }}
                        />
                      </label>
                    </div>

                    <div className="arona-form-grid-2">
                      <label className="ba-field">
                        <span>每日预算上限 (USD)</span>
                        <input
                          type="number"
                          className="ba-input"
                          min={0.01}
                          step={0.01}
                          disabled={!dailyBudgetEnabled}
                          value={dailyBudgetUsd}
                          onChange={(event) => setDailyBudgetUsd(event.target.value)}
                          onBlur={() => {
                            const val = Number(dailyBudgetUsd);
                            if (Number.isFinite(val) && val >= 0.01 && val !== chatSettings.daily_budget_usd) {
                              void onSaveChatSettings({ daily_budget_usd: val });
                            }
                          }}
                        />
                      </label>

                      <label className="ba-field">
                        <span>今日临时预算 (USD，可选)</span>
                        <input
                          type="number"
                          className="ba-input"
                          min={0.01}
                          step={0.01}
                          placeholder="留空不覆盖"
                          disabled={!dailyBudgetEnabled}
                          value={temporaryDailyBudgetUsd}
                          onChange={(event) => setTemporaryDailyBudgetUsd(event.target.value)}
                          onBlur={() => {
                            const trimmed = temporaryDailyBudgetUsd.trim();
                            const val = trimmed ? Number(trimmed) : null;
                            if (val === null || (Number.isFinite(val) && val >= 0.01)) {
                              if (val !== chatSettings.temporary_daily_budget_usd) {
                                void onSaveChatSettings({ temporary_daily_budget_usd: val });
                              }
                            }
                          }}
                        />
                      </label>
                    </div>

                    <div className="ba-field">
                      <span>后端日志级别</span>
                      <div className="ba-option-choices" role="radiogroup" aria-label="日志级别">
                        <label className="ba-radio">
                          <input
                            type="radio"
                            name="log-level"
                            checked={logLevelOption === "INFO"}
                            onChange={() => {
                              setLogLevelOption("INFO");
                              void onSetLogLevel("INFO");
                            }}
                          />
                          <span>INFO（标准）</span>
                        </label>
                        <label className="ba-radio">
                          <input
                            type="radio"
                            name="log-level"
                            checked={logLevelOption === "TRACE"}
                            onChange={() => {
                              setLogLevelOption("TRACE");
                              void onSetLogLevel("TRACE");
                            }}
                          />
                          <span>TRACE（详细调试）</span>
                        </label>
                      </div>
                    </div>
                  </section>
                </>
              )}

              {/* ───────── AI PROVIDERS & CUSTOM MODELS ───────── */}
              {activeTab === "providers" && (
                <>
                  <section className="ba-option-group">
                    <h3 className="ba-option-title">快速添加主流大模型 API 密钥</h3>

                    {!encryptionKeyReady && (
                      <div className="arona-alert-error" role="alert">
                        <strong>服务端未配置加密密钥：</strong>
                        后端未设置 <code>AUTH_TOKEN_SECRET</code>，暂时无法保存新提供商或更新 API 密钥。
                      </div>
                    )}

                    <p className="ba-help">
                      点选下方任意厂商自动填入端点与通信协议，也可以填写任意 OpenAI / Anthropic / Gemini 兼容中转地址（填 <code>/v1</code> 根地址会自动补全路径）。
                    </p>

                    <div className="arona-preset-grid" role="group" aria-label="主流厂商快捷预设">
                      {PROVIDER_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          className={`ba-button ba-button--flat ba-button--sm ba-button--toggle arona-preset-btn${
                            activePresetId === preset.id ? "" : " ba-button--secondary"
                          }`}
                          aria-pressed={activePresetId === preset.id}
                          onClick={() => applyPreset(preset)}
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>

                    {activePreset ? (
                      <div className="ba-option-note">
                        <strong>{activePreset.label}：</strong>
                        {activePreset.hint}
                      </div>
                    ) : null}

                    <div className="arona-form-grid-2">
                      <label className="ba-field">
                        <span>提供商名称</span>
                        <input
                          className="ba-input"
                          value={providerForm.name}
                          onChange={(e) => setProviderForm({ ...providerForm, name: e.target.value })}
                          placeholder="例如：DeepSeek / OpenAI / Anthropic"
                        />
                      </label>

                      <label className="ba-field">
                        <span>API 协议</span>
                        <select
                          className="ba-input"
                          value={providerForm.protocol}
                          onChange={(e) =>
                            setProviderForm({ ...providerForm, protocol: e.target.value as AiProviderProtocol })
                          }
                        >
                          {PROVIDER_PROTOCOL_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <label className="ba-field">
                      <span>接口地址 (Base URL 或完整 Endpoint)</span>
                      <input
                        className="ba-input arona-mono-input"
                        value={providerForm.endpoint}
                        onChange={(e) => setProviderForm({ ...providerForm, endpoint: e.target.value })}
                        placeholder="https://api.openai.com/v1 或 https://api.anthropic.com/v1/messages"
                      />
                    </label>

                    <div className="arona-form-grid-2">
                      <label className="ba-field">
                        <span>API Key（自动去除误粘贴的 Bearer 前缀与空白）</span>
                        <div className="arona-key-input-wrap">
                          <input
                            type={showAddApiKey ? "text" : "password"}
                            className="ba-input arona-mono-input"
                            value={providerForm.api_key}
                            onChange={(e) => setProviderForm({ ...providerForm, api_key: e.target.value })}
                            placeholder={activePreset?.keyPlaceholder || "sk-... / sk-ant-... / AIza..."}
                            autoComplete="off"
                          />
                          <button
                            type="button"
                            className="ba-button ba-button--ghost ba-button--icon ba-button--sm"
                            aria-label={showAddApiKey ? "隐藏密钥" : "显示密钥"}
                            onClick={() => setShowAddApiKey((v) => !v)}
                          >
                            {showAddApiKey ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
                          </button>
                        </div>
                      </label>

                      {canManageAi ? (
                        <label className="ba-field">
                          <span>可见范围</span>
                          <select
                            className="ba-input"
                            value={providerForm.visibility}
                            onChange={(e) => setProviderForm({ ...providerForm, visibility: e.target.value })}
                          >
                            <option value="private">仅自己可见</option>
                            <option value="global">全局共享（所有成员可用）</option>
                          </select>
                        </label>
                      ) : null}
                    </div>

                    {addTestResult ? (
                      <div
                        className={addTestResult.ok ? "ba-option-note arona-test-ok" : "arona-alert-error"}
                        role="status"
                        aria-live="polite"
                      >
                        {addTestResult.ok ? (
                          <>
                            <CheckCircle2 size={15} style={{ display: "inline", verticalAlign: "-3px", marginRight: 6 }} />
                            <strong>连通测试通过</strong> · 协议：<code>{addTestResult.protocol}</code>
                            {addTestResult.latency_ms !== undefined ? ` · 耗时 ${addTestResult.latency_ms}ms` : ""}
                            {addTestResult.model_count !== undefined ? ` · 发现 ${addTestResult.model_count} 个模型` : ""}
                            {addTestResult.note ? ` · ${addTestResult.note}` : ""}
                          </>
                        ) : (
                          <>
                            <strong>连通测试失败：</strong>
                            {addTestResult.error || `HTTP ${addTestResult.status ?? "错误"}`}
                          </>
                        )}
                      </div>
                    ) : null}

                    <div className="arona-provider-form-actions">
                      <button
                        type="button"
                        className={`ba-button ba-button--secondary${testingAddProvider ? " ba-button--loading" : ""}`}
                        disabled={
                          testingAddProvider ||
                          !providerForm.endpoint.trim() ||
                          (!providerForm.api_key.trim() && !canKeylessProvider)
                        }
                        onClick={() => void handleTestAddForm()}
                      >
                        <Zap size={15} aria-hidden="true" />
                        <span>测试连接</span>
                      </button>

                      <button
                        type="button"
                        className={`ba-button${savingProvider ? " ba-button--loading" : ""}`}
                        disabled={
                          !encryptionKeyReady ||
                          loading ||
                          savingProvider ||
                          !providerForm.name.trim() ||
                          !providerForm.endpoint.trim() ||
                          (!providerForm.api_key.trim() && !canKeylessProvider)
                        }
                        onClick={async () => {
                          setSavingProvider(true);
                          try {
                            await onCreateAiProvider({
                              name: providerForm.name.trim(),
                              endpoint: providerForm.endpoint.trim(),
                              api_key: providerForm.api_key.trim(),
                              protocol: providerForm.protocol,
                              visibility: providerForm.visibility,
                            });
                            setProviderForm({ name: "", endpoint: "", api_key: "", protocol: "auto", visibility: "private" });
                            setAddTestResult(null);
                          } finally {
                            setSavingProvider(false);
                          }
                        }}
                      >
                        <Plus size={15} aria-hidden="true" />
                        <span>保存提供商</span>
                      </button>
                    </div>
                  </section>

                  <section className="ba-option-group">
                    <h3 className="ba-option-title">已配置提供商（{aiProviders.length}）</h3>
                    {aiProviders.length === 0 ? (
                      <div className="ba-content-empty">暂未配置模型提供商，请在上方点选厂商预设添加。</div>
                    ) : (
                      <ul className="ba-content-list">
                        {aiProviders.map((p) => {
                          const isOwner = p.owner_id === instanceId;
                          const canEdit = canManageAi || (isOwner && !p.is_built_in);
                          const isGlobal = p.visibility === "global" || p.is_built_in;
                          const testResult = providerTestResults[p.id];
                          const isTesting = testingProviderId === p.id;
                          return (
                            <li key={p.id} className="ba-content-row ba-content-row--accent arona-provider-row">
                              <div className="ba-content-row__body">
                                <div className="arona-provider-head">
                                  <h3>{p.name}</h3>
                                  <span className="ba-tag">
                                    {PROTOCOL_BADGE_LABEL[p.protocol || "auto"] || p.protocol || "自动识别"}
                                  </span>
                                  {p.is_built_in ? (
                                    <span className="arona-soft-tag">内置默认</span>
                                  ) : (
                                    <span className="arona-soft-tag">
                                      {isGlobal ? "全局共享" : isOwner ? "个人密钥" : p.owner_email || "个人"}
                                    </span>
                                  )}
                                </div>
                                <p className="arona-mono-text">{p.endpoint}</p>
                                <p className="arona-mono-text">密钥：{p.api_key_masked}</p>
                                {testResult ? (
                                  <p className={testResult.ok ? "arona-inline-ok" : "ba-error"} style={{ marginTop: 4 }}>
                                    {testResult.ok
                                      ? `✓ 连通正常（${testResult.protocol}${testResult.latency_ms ? ` · ${testResult.latency_ms}ms` : ""}${testResult.model_count !== undefined ? ` · ${testResult.model_count} 模型` : ""}）`
                                      : `✕ ${testResult.error || "连接异常"}`}
                                  </p>
                                ) : null}
                              </div>

                              <div className="arona-row-actions">
                                <button
                                  type="button"
                                  className={`ba-button ba-button--secondary ba-button--flat ba-button--sm${isTesting ? " ba-button--loading" : ""}`}
                                  disabled={isTesting}
                                  onClick={() => void handleTestSavedProvider(p)}
                                >
                                  <Zap size={13} aria-hidden="true" />
                                  <span>测试</span>
                                </button>
                                {!p.is_built_in && canEdit ? (
                                  <>
                                    <button
                                      type="button"
                                      className="ba-button ba-button--white ba-button--flat ba-button--sm"
                                      onClick={() => void handleFetchModelsForProvider(p.id)}
                                    >
                                      <Download size={13} aria-hidden="true" />
                                      <span>拉取模型</span>
                                    </button>
                                    {canManageAi ? (
                                      <button
                                        type="button"
                                        className="ba-button ba-button--white ba-button--flat ba-button--sm"
                                        onClick={() =>
                                          void onUpdateAiProvider(p.id, { visibility: isGlobal ? "private" : "global" })
                                        }
                                      >
                                        {isGlobal ? "设为私密" : "设为共享"}
                                      </button>
                                    ) : null}
                                    <button
                                      type="button"
                                      className="ba-button ba-button--ghost ba-button--icon ba-button--sm"
                                      aria-label={`编辑提供商 ${p.name}`}
                                      onClick={() => {
                                        setEditingProviderId(p.id);
                                        setShowEditApiKey(false);
                                        setEditProviderForm({
                                          name: p.name,
                                          endpoint: p.endpoint,
                                          api_key: "",
                                          protocol: p.protocol || "auto",
                                          visibility: p.visibility || "private",
                                        });
                                      }}
                                    >
                                      <Edit2 size={14} aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      className="ba-button ba-button--outline ba-button--icon ba-button--sm arona-btn-warn"
                                      aria-label={`删除提供商 ${p.name}`}
                                      onClick={() => setConfirmAction({ kind: "delete-provider", provider: p })}
                                    >
                                      <Trash2 size={14} aria-hidden="true" />
                                    </button>
                                  </>
                                ) : null}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </section>

                  <section className="ba-option-group">
                    <h3 className="ba-option-title">自定义模型列表（{aiModels.length}）</h3>
                    <div className="arona-table-wrap">
                      <table className="arona-table">
                        <thead>
                          <tr>
                            <th>提供商</th>
                            <th>模型名称 / ID</th>
                            <th>价格 ($/1M)</th>
                            <th>操作</th>
                          </tr>
                        </thead>
                        <tbody>
                          {aiModels.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="arona-table-empty">
                                暂未添加自定义模型。请先在下方选择提供商后添加模型。
                              </td>
                            </tr>
                          ) : (
                            aiModels.map((m) => (
                              <tr key={m.id} className={m.is_active ? "" : "is-muted"}>
                                <td>{m.provider_name}</td>
                                <td>
                                  <strong>{m.name}</strong>
                                  <div className="arona-mono-text">{m.model_id}</div>
                                </td>
                                <td className="arona-mono-text">
                                  ${m.input_usd_per_million} / ${m.output_usd_per_million}
                                </td>
                                <td>
                                  <div className="arona-row-actions">
                                    <button
                                      type="button"
                                      className={`ba-button ba-button--flat ba-button--sm${
                                        m.is_active ? "" : " ba-button--secondary"
                                      }`}
                                      onClick={() => void onUpdateAiModel(m.id, { is_active: !m.is_active })}
                                    >
                                      {m.is_active ? "已启用" : "已停用"}
                                    </button>
                                    <button
                                      type="button"
                                      className="ba-button ba-button--outline ba-button--icon ba-button--sm arona-btn-warn"
                                      aria-label={`删除模型 ${m.name}`}
                                      onClick={() => setConfirmAction({ kind: "delete-model", model: m })}
                                    >
                                      <Trash2 size={13} aria-hidden="true" />
                                    </button>
                                  </div>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="arona-subpanel">
                      <div className="arona-subpanel__head">
                        <h4>添加模型到对话列表</h4>
                        <button
                          type="button"
                          className={`ba-button ba-button--secondary ba-button--flat ba-button--sm${
                            upstreamLoading ? " ba-button--loading" : ""
                          }`}
                          disabled={upstreamLoading}
                          onClick={() => void handleFetchModelsForProvider(modelForm.provider_id || undefined)}
                        >
                          <RefreshCw size={13} aria-hidden="true" />
                          <span>拉取该厂商模型</span>
                        </button>
                      </div>

                      <div className="arona-form-grid-2">
                        <label className="ba-field">
                          <span>所属提供商</span>
                          <select
                            className="ba-input"
                            value={modelForm.provider_id}
                            onChange={(e) => setModelForm({ ...modelForm, provider_id: e.target.value })}
                          >
                            <option value="">请选择提供商</option>
                            {editableProviders.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="ba-field">
                          <span>模型 ID（如 gpt-4.1 / claude-sonnet-4-5 / deepseek-reasoner）</span>
                          <input
                            className="ba-input arona-mono-input"
                            value={modelForm.model_id}
                            onChange={(e) => setModelForm({ ...modelForm, model_id: e.target.value })}
                            placeholder="deepseek-reasoner"
                          />
                        </label>
                      </div>

                      {matchedSampleModels.length > 0 ? (
                        <div className="arona-sample-models">
                          <span className="ba-help" style={{ margin: 0 }}>
                            <Sparkles size={13} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />
                            常用模型一键填入：
                          </span>
                          <div className="arona-sample-chips">
                            {matchedSampleModels.map((sample) => (
                              <button
                                key={sample.id}
                                type="button"
                                className="ba-button ba-button--white ba-button--flat ba-button--sm"
                                onClick={() =>
                                  setModelForm((prev) => ({
                                    ...prev,
                                    model_id: sample.id,
                                    name: sample.name,
                                    input: String(sample.input),
                                    output: String(sample.output),
                                  }))
                                }
                              >
                                {sample.name}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      {upstreamError ? <p className="ba-help">{upstreamError}</p> : null}

                      {upstreamModels.length > 0 ? (
                        <div className="arona-upstream-box">
                          <div className="arona-search-row">
                            <Search size={14} aria-hidden="true" />
                            <input
                              className="ba-input"
                              placeholder={`从已拉取的 ${upstreamModels.length} 个模型中筛选并点选填入…`}
                              value={modelSearch}
                              onChange={(e) => setModelSearch(e.target.value)}
                            />
                          </div>
                          <div className="arona-upstream-list">
                            {filteredUpstreamModels.map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                className="arona-upstream-item"
                                onClick={() => {
                                  const inputPrice = Number(m.pricing?.prompt || m.pricing?.input || 0) * 1_000_000;
                                  const outputPrice = Number(m.pricing?.completion || m.pricing?.output || 0) * 1_000_000;
                                  setModelForm((prev) => ({
                                    ...prev,
                                    model_id: m.id,
                                    name: m.name || m.id,
                                    input: inputPrice > 0 ? inputPrice.toFixed(4) : prev.input,
                                    output: outputPrice > 0 ? outputPrice.toFixed(4) : prev.output,
                                  }));
                                }}
                              >
                                <span>
                                  <strong>{m.name}</strong>
                                  <small className="arona-mono-text">{m.id}</small>
                                </span>
                                <Plus size={14} aria-hidden="true" />
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      <div className="arona-form-grid-3">
                        <label className="ba-field">
                          <span>显示名称</span>
                          <input
                            className="ba-input"
                            value={modelForm.name}
                            onChange={(e) => setModelForm({ ...modelForm, name: e.target.value })}
                            placeholder="DeepSeek R1"
                          />
                        </label>
                        <label className="ba-field">
                          <span>输入价格 ($/1M)</span>
                          <input
                            type="number"
                            step="0.01"
                            className="ba-input"
                            value={modelForm.input}
                            onChange={(e) => setModelForm({ ...modelForm, input: e.target.value })}
                          />
                        </label>
                        <label className="ba-field">
                          <span>输出价格 ($/1M)</span>
                          <input
                            type="number"
                            step="0.01"
                            className="ba-input"
                            value={modelForm.output}
                            onChange={(e) => setModelForm({ ...modelForm, output: e.target.value })}
                          />
                        </label>
                      </div>

                      <button
                        type="button"
                        className="ba-button ba-button--block"
                        disabled={loading || !modelForm.provider_id || !modelForm.model_id.trim() || !modelForm.name.trim()}
                        onClick={async () => {
                          await onCreateAiModel({
                            provider_id: modelForm.provider_id,
                            model_id: modelForm.model_id.trim(),
                            name: modelForm.name.trim(),
                            input_usd_per_million: Number(modelForm.input) || 0,
                            output_usd_per_million: Number(modelForm.output) || 0,
                          });
                          setModelForm((prev) => ({ ...prev, model_id: "", name: "", input: "0", output: "0" }));
                        }}
                      >
                        <Plus size={15} aria-hidden="true" />
                        <span>添加到模型列表</span>
                      </button>
                    </div>
                  </section>
                </>
              )}

              {/* ───────── ADMIN USERS ───────── */}
              {activeTab === "users" && isAdmin && (
                <section className="ba-option-group">
                  <h3 className="ba-option-title">成员权限与预算</h3>
                  <p className="ba-help">
                    仅超级管理员可管理用户权限与限额；受委派的成员无法授予或撤销管理员身份。
                  </p>
                  <div className="arona-table-wrap">
                    <table className="arona-table">
                      <thead>
                        <tr>
                          <th>用户</th>
                          <th>管理模型</th>
                          <th>查看全员</th>
                          <th>预算开关</th>
                          <th>日限额 (USD)</th>
                          <th>请求 / 费用</th>
                        </tr>
                      </thead>
                      <tbody>
                        {adminUsers.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="arona-table-empty">
                              {adminUsersLoading ? "正在加载成员列表…" : "暂无用户数据。"}
                            </td>
                          </tr>
                        ) : (
                          adminUsers.map((u) => (
                            <tr key={u.user_id}>
                              <td>
                                <strong>{u.username}</strong>
                                <div className="arona-mono-text">
                                  {u.is_admin ? "超级管理员" : u.email || u.user_id}
                                </div>
                              </td>
                              <td>
                                <label className="ba-check ba-check--sm">
                                  <input
                                    type="checkbox"
                                    disabled={u.is_admin}
                                    checked={u.can_manage_ai}
                                    aria-label={`${u.username} 管理模型权限`}
                                    onChange={(e) =>
                                      void onUpdateUserPermissions(u.user_id, { can_manage_ai: e.target.checked })
                                    }
                                  />
                                </label>
                              </td>
                              <td>
                                <label className="ba-check ba-check--sm">
                                  <input
                                    type="checkbox"
                                    disabled={u.is_admin}
                                    checked={u.can_view_all_users}
                                    aria-label={`${u.username} 查看全员权限`}
                                    onChange={(e) =>
                                      void onUpdateUserPermissions(u.user_id, { can_view_all_users: e.target.checked })
                                    }
                                  />
                                </label>
                              </td>
                              <td>
                                <label className="ba-check ba-check--sm">
                                  <input
                                    type="checkbox"
                                    checked={u.daily_budget_enabled ?? true}
                                    aria-label={`${u.username} 启用每日预算`}
                                    onChange={(e) =>
                                      void onUpdateUserBudget(u.user_id, { daily_budget_enabled: e.target.checked })
                                    }
                                  />
                                </label>
                              </td>
                              <td>
                                <input
                                  type="number"
                                  min={0.01}
                                  step={0.1}
                                  className="ba-input arona-budget-input"
                                  defaultValue={u.daily_budget_usd ?? 4}
                                  aria-label={`${u.username} 每日预算`}
                                  onBlur={(e) => {
                                    const val = Number(e.target.value);
                                    if (Number.isFinite(val) && val > 0 && val !== u.daily_budget_usd) {
                                      void onUpdateUserBudget(u.user_id, { daily_budget_usd: val });
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter") e.currentTarget.blur();
                                  }}
                                />
                              </td>
                              <td className="arona-mono-text">
                                <div>{u.total_requests} 次</div>
                                <div>${u.total_cost_usd.toFixed(4)}</div>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {/* ───────── USAGE ANALYTICS ───────── */}
              {activeTab === "usage" && (
                <>
                  <section className="ba-option-group">
                    <h3 className="ba-option-title">当前会话用量</h3>
                    <div className="arona-stat-grid arona-stat-grid--2">
                      <div className="arona-stat-tile">
                        <span>当前会话 Tokens</span>
                        <strong>{Math.max(0, Number(sessionUsage?.total_tokens ?? 0)).toLocaleString()}</strong>
                      </div>
                      <div className="arona-stat-tile">
                        <span>当前会话估算费用</span>
                        <strong>{formatUsd(sessionUsage?.total_cost_usd ?? 0)}</strong>
                      </div>
                    </div>
                    <p className="ba-help">
                      为保持对话界面清爽，所有 Token 消耗与费用明细均统一收纳于本页签内查看。
                    </p>
                  </section>

                  <section className="ba-option-group">
                    <h3 className="ba-option-title">今日预算进度（UTC {usageDate}）</h3>
                    <div className="arona-progress-head">
                      <span>已用 {formatUsd(usageSpentUsd)} / 预算 {formatUsd(usageBudgetUsd)}</span>
                      <strong>{usageProgressPercent.toFixed(1)}%</strong>
                    </div>
                    <progress className="ba-progress" max={100} value={usageProgressPercent} />
                    <p className="ba-help">剩余可用：{formatUsd(usageRemainingUsd)}</p>
                    {limitsEnabled ? (
                      <div className="ba-option-note">
                        内置模型存在每日频率限额；在「API 与厂商」页签添加自有 API 密钥后即可绕过内置限流。
                      </div>
                    ) : null}
                  </section>

                  {userLimits && userLimits.enabled ? (
                    <section className="ba-option-group">
                      <h3 className="ba-option-title">资源配额</h3>
                      <div className="arona-progress-head">
                        <span>每日内置请求次数</span>
                        <strong>{userLimits.current_daily_req} / {userLimits.max_daily_req}</strong>
                      </div>
                      <progress
                        className="ba-progress"
                        max={Math.max(1, userLimits.max_daily_req)}
                        value={Math.min(userLimits.max_daily_req, userLimits.current_daily_req)}
                      />

                      <div className="arona-progress-head" style={{ marginTop: "0.9rem" }}>
                        <span>附件存储空间</span>
                        <strong>{userLimits.current_storage_mb.toFixed(1)} / {userLimits.max_storage_mb} MB</strong>
                      </div>
                      <progress
                        className="ba-progress"
                        max={Math.max(1, userLimits.max_storage_mb)}
                        value={Math.min(userLimits.max_storage_mb, userLimits.current_storage_mb)}
                      />
                      <p className="ba-help">单文件上传上限：{userLimits.max_single_file_mb} MB</p>
                    </section>
                  ) : null}

                  <section className="ba-option-group">
                    <h3 className="ba-option-title">累计用量总览</h3>
                    <div className="arona-stat-grid">
                      <div className="arona-stat-tile">
                        <span>总请求次数</span>
                        <strong>{usage?.total_requests ?? 0}</strong>
                      </div>
                      <div className="arona-stat-tile">
                        <span>累计 Tokens</span>
                        <strong>{(usage?.total_tokens ?? 0).toLocaleString()}</strong>
                      </div>
                      <div className="arona-stat-tile">
                        <span>累计估算费用</span>
                        <strong>{formatUsd(usage?.total_cost_usd ?? 0)}</strong>
                      </div>
                    </div>

                    <div className="arona-table-wrap" style={{ marginTop: "0.9rem" }}>
                      <table className="arona-table">
                        <thead>
                          <tr>
                            <th>模型</th>
                            <th>Tokens</th>
                            <th>费用 (USD)</th>
                          </tr>
                        </thead>
                        <tbody>
                          {usageRows.length === 0 ? (
                            <tr>
                              <td colSpan={3} className="arona-table-empty">暂无用量记录。</td>
                            </tr>
                          ) : (
                            usageRows.map((item) => (
                              <tr key={item.model}>
                                <td className="arona-mono-text">{item.model}</td>
                                <td>{item.total_tokens.toLocaleString()}</td>
                                <td className="arona-mono-text">{formatUsd(item.cost_usd)}</td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </>
              )}

              {/* ───────── ADVANCED & SYSTEM ───────── */}
              {activeTab === "advanced" && (
                <>
                  {IS_DESKTOP_APP || (onLogout && !IS_DESKTOP_APP) ? (
                    <section className="ba-option-group">
                      <h3 className="ba-option-title">{IS_DESKTOP_APP ? "本地目录" : "账号会话"}</h3>
                      <div className="arona-row-actions">
                        {IS_DESKTOP_APP ? (
                          <button type="button" className="ba-button ba-button--secondary" onClick={() => void openDesktopDataDir()}>
                            <FolderOpen size={15} aria-hidden="true" />
                            <span>打开本地数据目录</span>
                          </button>
                        ) : null}
                        {onLogout && !IS_DESKTOP_APP ? (
                          <button type="button" className="ba-button ba-button--outline arona-btn-warn" onClick={() => void onLogout()}>
                            <LogOut size={15} aria-hidden="true" />
                            <span>退出登录</span>
                          </button>
                        ) : null}
                      </div>
                    </section>
                  ) : null}

                  <section className="ba-option-group">
                    <h3 className="ba-option-title">图片压缩与附件请求模式</h3>
                    <div className="ba-setting-row">
                      <div className="ba-setting-row__label">
                        <strong>高分辨率图片自动缩放</strong>
                        <small>上传前按比例缩小超大图片，降低视觉模型 Token 消耗。</small>
                      </div>
                      <label className="ba-switch">
                        <input
                          type="checkbox"
                          checked={imageCompressionEnabled}
                          onChange={(event) => {
                            const val = event.target.checked;
                            setImageCompressionEnabled(val);
                            void onSaveChatSettings({ image_compression_enabled: val });
                          }}
                        />
                      </label>
                    </div>

                    {imageCompressionEnabled ? (
                      <label className="ba-field">
                        <span>图片最长边限制</span>
                        <select
                          className="ba-input"
                          value={imageMaxDimension}
                          onChange={(event) => {
                            const val = Number(event.target.value);
                            setImageMaxDimension(String(val));
                            void onSaveChatSettings({ image_max_dimension: val });
                          }}
                        >
                          <option value="1024">1024px（极速省流）</option>
                          <option value="1536">1536px（紧凑）</option>
                          <option value="2048">2048px（推荐默认）</option>
                          <option value="4096">4096px（高细节）</option>
                        </select>
                      </label>
                    ) : null}

                    <div className="ba-field">
                      <span>纯文本/代码附件发送方式</span>
                      <div className="ba-option-choices" role="radiogroup" aria-label="文本附件发送方式">
                        <label className="ba-radio">
                          <input
                            type="radio"
                            name="text-extract-mode"
                            checked={textFileExtractionMode === "xml"}
                            onChange={() => {
                              setTextFileExtractionMode("xml");
                              void onSaveChatSettings({ text_file_extraction_mode: "xml" });
                            }}
                          />
                          <span>提取正文以 XML 嵌入提示词（默认）</span>
                        </label>
                        <label className="ba-radio">
                          <input
                            type="radio"
                            name="text-extract-mode"
                            checked={textFileExtractionMode === "url"}
                            onChange={() => {
                              setTextFileExtractionMode("url");
                              void onSaveChatSettings({ text_file_extraction_mode: "url" });
                            }}
                          />
                          <span>保留为下载链接</span>
                        </label>
                      </div>
                    </div>

                    <div className="ba-field">
                      <span>二进制附件载荷格式</span>
                      <div className="ba-option-choices" role="radiogroup" aria-label="附件载荷格式">
                        <label className="ba-radio">
                          <input
                            type="radio"
                            name="attachment-mode"
                            checked={attachmentMode === "url"}
                            onChange={() => {
                              setAttachmentMode("url");
                              void onSaveChatSettings({ attachment_mode: "url" });
                            }}
                          />
                          <span>标准 URL 模式（默认）</span>
                        </label>
                        <label className="ba-radio">
                          <input
                            type="radio"
                            name="attachment-mode"
                            checked={attachmentMode === "base64"}
                            onChange={() => {
                              setAttachmentMode("base64");
                              void onSaveChatSettings({ attachment_mode: "base64" });
                            }}
                          />
                          <span>直接 Base64 编码（适配无公网回调/内网中转）</span>
                        </label>
                      </div>
                    </div>

                    <div className="ba-setting-row">
                      <div className="ba-setting-row__label">
                        <strong>禁用 max_tokens / max_output_tokens 字段</strong>
                        <small>某些严苛网关或新模型拒绝固定输出上限参数时可开启此项。</small>
                      </div>
                      <label className="ba-switch">
                        <input
                          type="checkbox"
                          checked={disableMaxOutputTokens}
                          onChange={(event) => {
                            const val = event.target.checked;
                            setDisableMaxOutputTokens(val);
                            void onSaveChatSettings({ disable_max_output_tokens: val });
                          }}
                        />
                      </label>
                    </div>
                  </section>

                  <section className="ba-option-group">
                    <h3 className="ba-option-title">数据校准与系统信息</h3>
                    <p className="ba-help">
                      若统计数字与历史对话不一致，可重新扫描数据库校准聚合用量。
                    </p>
                    <button
                      type="button"
                      className="ba-button ba-button--secondary"
                      disabled={loading}
                      onClick={() => setConfirmAction({ kind: "sync-usage" })}
                    >
                      <RefreshCw size={15} aria-hidden="true" />
                      <span>重算用量统计</span>
                    </button>

                    <div className="ba-option-note" style={{ marginTop: "0.9rem" }}>
                      <div><strong>运行模式：</strong><code>{IS_DESKTOP_APP ? "Windows 桌面客户端 (.exe)" : "Web / 浏览器模式"}</code></div>
                      {DESKTOP_DATA_DIR ? (
                        <div><strong>本地数据路径：</strong><code>{DESKTOP_DATA_DIR}</code></div>
                      ) : null}
                      <div><strong>实例 ID：</strong><code>{instanceId || "unknown"}</code></div>
                      <div><strong>数据库架构版本：</strong><code>v{schemaVersion || "unknown"}</code></div>
                    </div>
                  </section>
                </>
              )}
            </div>
          </div>
        </div>
      </BaDialog>

      {/* Edit Provider Native Modal */}
      <BaDialog
        open={Boolean(editingProviderId)}
        title="编辑提供商"
        closeLabel="关闭编辑提供商弹窗"
        onClose={() => setEditingProviderId(null)}
        footer={
          <>
            <button type="button" className="ba-button ba-button--secondary" onClick={() => setEditingProviderId(null)}>
              取消
            </button>
            <button
              type="button"
              className="ba-button ba-button--accent"
              disabled={!encryptionKeyReady || loading || !editProviderForm.name.trim() || !editProviderForm.endpoint.trim()}
              onClick={async () => {
                if (!editingProviderId) return;
                const payload: {
                  name?: string;
                  endpoint?: string;
                  api_key?: string;
                  protocol?: AiProviderProtocol;
                  visibility?: string;
                } = {
                  name: editProviderForm.name.trim(),
                  endpoint: editProviderForm.endpoint.trim(),
                  protocol: editProviderForm.protocol,
                  visibility: editProviderForm.visibility,
                };
                if (editProviderForm.api_key.trim()) {
                  payload.api_key = editProviderForm.api_key.trim();
                }
                await onUpdateAiProvider(editingProviderId, payload);
                setEditingProviderId(null);
              }}
            >
              保存修改
            </button>
          </>
        }
      >
        <label className="ba-field">
          <span>名称</span>
          <input
            className="ba-input"
            value={editProviderForm.name}
            onChange={(e) => setEditProviderForm({ ...editProviderForm, name: e.target.value })}
          />
        </label>
        <label className="ba-field">
          <span>API 协议</span>
          <select
            className="ba-input"
            value={editProviderForm.protocol}
            onChange={(e) =>
              setEditProviderForm({ ...editProviderForm, protocol: e.target.value as AiProviderProtocol })
            }
          >
            {PROVIDER_PROTOCOL_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
        <label className="ba-field">
          <span>接口地址</span>
          <input
            className="ba-input arona-mono-input"
            value={editProviderForm.endpoint}
            onChange={(e) => setEditProviderForm({ ...editProviderForm, endpoint: e.target.value })}
          />
        </label>
        <label className="ba-field">
          <span>新 API Key（留空则保持当前密钥不变）</span>
          <div className="arona-key-input-wrap">
            <input
              type={showEditApiKey ? "text" : "password"}
              className="ba-input arona-mono-input"
              value={editProviderForm.api_key}
              onChange={(e) => setEditProviderForm({ ...editProviderForm, api_key: e.target.value })}
              placeholder="留空保持不变"
            />
            <button
              type="button"
              className="ba-button ba-button--ghost ba-button--icon ba-button--sm"
              aria-label={showEditApiKey ? "隐藏密钥" : "显示密钥"}
              onClick={() => setShowEditApiKey((v) => !v)}
            >
              {showEditApiKey ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
            </button>
          </div>
        </label>
        {canManageAi ? (
          <label className="ba-field">
            <span>可见范围</span>
            <select
              className="ba-input"
              value={editProviderForm.visibility}
              onChange={(e) => setEditProviderForm({ ...editProviderForm, visibility: e.target.value })}
            >
              <option value="private">仅自己可见</option>
              <option value="global">全局共享</option>
            </select>
          </label>
        ) : null}
      </BaDialog>

      {/* Rename Workspace Native Modal */}
      <BaDialog
        open={Boolean(renameWsTarget)}
        title="重命名工作区"
        closeLabel="关闭重命名工作区弹窗"
        onClose={() => setRenameWsTarget(null)}
        footer={
          <>
            <button type="button" className="ba-button ba-button--secondary" onClick={() => setRenameWsTarget(null)}>
              取消
            </button>
            <button
              type="submit"
              form="arona-rename-ws-form"
              className="ba-button ba-button--accent"
              disabled={!renameWsInput.trim()}
            >
              保存
            </button>
          </>
        }
      >
        <form id="arona-rename-ws-form" onSubmit={(e) => void handleRenameWorkspaceSubmit(e)}>
          <label className="ba-field">
            <span>工作区名称</span>
            <input
              className="ba-input"
              value={renameWsInput}
              onChange={(e) => setRenameWsInput(e.target.value)}
              maxLength={60}
              autoFocus
            />
          </label>
        </form>
      </BaDialog>

      {/* Confirm Destructive Action Native Modal */}
      <BaConfirmDialog
        open={Boolean(confirmAction)}
        title={
          confirmAction?.kind === "delete-provider"
            ? "删除提供商"
            : confirmAction?.kind === "delete-model"
              ? "删除自定义模型"
              : "重算用量统计"
        }
        message={
          confirmAction?.kind === "delete-provider"
            ? `确定要删除提供商「${confirmAction.provider.name}」吗？若仍有模型引用该提供商，请先删除对应模型。`
            : confirmAction?.kind === "delete-model"
              ? `确定要删除自定义模型「${confirmAction.model.name}」吗？`
              : "此操作将重新扫描你的全部历史用量记录并校准统计总额，是否继续？"
        }
        confirmLabel={confirmAction?.kind === "sync-usage" ? "开始校准" : "确认删除"}
        busy={confirmBusy}
        onCancel={() => setConfirmAction(null)}
        onConfirm={async () => {
          if (!confirmAction) return;
          setConfirmBusy(true);
          try {
            if (confirmAction.kind === "delete-provider") {
              await onDeleteAiProvider(confirmAction.provider.id);
            } else if (confirmAction.kind === "delete-model") {
              await onDeleteAiModel(confirmAction.model.id);
            } else {
              await onSyncUsage();
            }
            setConfirmAction(null);
          } finally {
            setConfirmBusy(false);
          }
        }}
      />
    </>
  );
};
