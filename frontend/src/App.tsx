import { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense } from "react";
import { useShallow } from "zustand/react/shallow";
import type { FormEvent, UIEvent } from "react";
import { GitBranch, MoreHorizontal, Pin, Search, X } from "lucide-react";
import { useAuth } from "@clerk/clerk-react";
import type { ChatPersona } from "@arona-chat/shared";
import { BootLoader } from "./components/BootLoader";
import { BaDialog } from "./components/BaDialog";
import { BaHeader, BaHelpDialog, BaTransitionCurtain, BaUpstreamClickBridge } from "./components/NextShell";
import { SenseiAvatar } from "./components/PersonaAvatar";
import { ToastStack } from "./components/ToastStack";
import { SESSION_TITLE_MAX_LENGTH } from "./constants/session";
import { useStore } from "./store/useStore";
import { isPreviewAvailable, IS_CLERK_AVAILABLE, PREVIEW_PASSWORD } from "./config";

const BottomDock = lazy(() => import("./components/BottomDock").then((m) => ({ default: m.BottomDock })));
const BtwDrawer = lazy(() => import("./components/BtwDrawer").then((m) => ({ default: m.BtwDrawer })));
const ChatInputArea = lazy(() => import("./components/ChatInputArea").then((m) => ({ default: m.ChatInputArea })));
const ChatSession = lazy(() => import("./components/ChatSession").then((m) => ({ default: m.ChatSession })));
const DailyView = lazy(() => import("./components/DailyView").then((m) => ({ default: m.DailyView })));
const AttachmentLibraryPanel = lazy(() =>
  import("./components/AttachmentLibraryPanel").then((m) => ({ default: m.AttachmentLibraryPanel })),
);
const AuthPanel = lazy(() => import("./components/AuthPanel").then((m) => ({ default: m.AuthPanel })));
const LibraryPanel = lazy(() => import("./components/LibraryPanel").then((m) => ({ default: m.LibraryPanel })));
const SettingsPanel = lazy(() => import("./components/SettingsPanel").then((m) => ({ default: m.SettingsPanel })));
const ShareModal = lazy(() => import("./components/ShareModal").then((m) => ({ default: m.ShareModal })));

type ChatRoute = { kind: "new" } | { kind: "session"; sessionId: string };
type CurtainRequest = {
  kind: "entry" | "persona";
  variant: "arona" | "plana";
  speed: number;
  key: number;
  onCovered?: () => void | Promise<void>;
};

const CHAT_NEW_PATH = "/chat/new";
const SESSION_LIST_ITEM_HEIGHT = 44;
const SESSION_LIST_ITEM_GAP = 6;
const SESSION_LIST_ITEM_STRIDE = SESSION_LIST_ITEM_HEIGHT + SESSION_LIST_ITEM_GAP;
const SESSION_LIST_OVERSCAN = 6;

const preloadWorkspaceAssets = () =>
  Promise.allSettled([
    window.BAMotion?.load?.() ?? Promise.resolve(),
    typeof document !== "undefined" && document.fonts ? document.fonts.ready : Promise.resolve(),
    import("./components/BottomDock"),
    import("./components/ChatSession"),
    import("./components/ChatInputArea"),
    import("./components/BtwDrawer"),
  ]);

const waitTwoFrames = () =>
  Promise.race([
    new Promise<void>((resolve) => {
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => resolve());
      });
    }),
    new Promise<void>((resolve) => window.setTimeout(resolve, 160)),
  ]);

const parseChatRoute = (pathname: string): ChatRoute | null => {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  if (normalized === CHAT_NEW_PATH) {
    return { kind: "new" };
  }
  const match = /^\/chat\/([^/]+)$/.exec(normalized);
  if (!match) {
    return null;
  }
  try {
    const sessionId = decodeURIComponent(match[1]).trim();
    if (!sessionId || sessionId.toLowerCase() === "new") {
      return { kind: "new" };
    }
    return { kind: "session", sessionId };
  } catch {
    return null;
  }
};

function App() {
  const [bootComplete, setBootComplete] = useState(false);
  const [workspaceEntered, setWorkspaceEntered] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(() => window.matchMedia("(min-width: 1080px)").matches);
  const [dailyOpen, setDailyOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [attachmentLibraryOpen, setAttachmentLibraryOpen] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [shareModalTarget, setShareModalTarget] = useState<{ id: string; title: string } | null>(null);
  const [menuSessionId, setMenuSessionId] = useState<string | null>(null);
  const [sessionSearch, setSessionSearch] = useState("");
  const [renameSessionTarget, setRenameSessionTarget] = useState<{ id: string; title: string } | null>(null);
  const [renameTitleInput, setRenameTitleInput] = useState("");
  const [curtainState, setCurtainState] = useState<CurtainRequest | null>(null);
  const [sessionListMetrics, setSessionListMetrics] = useState({ height: 0, scrollTop: 0 });
  const sessionListRef = useRef<HTMLDivElement | null>(null);
  const sessionListScrollTopRef = useRef(0);
  const sessionListScrollFrameRef = useRef<number | null>(null);
  const hasPlayedEntryAnimation = useRef(false);
  const sawAuthPanelRef = useRef(false);
  const pendingPersonaRef = useRef<ChatPersona | null>(null);
  const preloadPromiseRef = useRef<Promise<unknown> | null>(null);
  const routeSyncReadyRef = useRef(false);

  const ensurePreloaded = useCallback(() => {
    if (!preloadPromiseRef.current) {
      preloadPromiseRef.current = preloadWorkspaceAssets();
    }
    return preloadPromiseRef.current;
  }, []);

  const clerk = IS_CLERK_AVAILABLE ? useAuth() : null;
  const getToken = clerk?.getToken;
  const signOut = clerk?.signOut;
  const clerkIsLoaded = clerk?.isLoaded;
  const clerkIsSignedIn = clerk?.isSignedIn;

  const lastAuthInitializedRef = useRef<{ isLoaded: boolean; isSignedIn: boolean } | null>(null);

  const {
    theme,
    authReady,
    authLoading,
    authenticated,
    accessDenied,
    accessDeniedMessage,
    setAccessDenied,
    previewMode,
    backendBuildHash,
    backendBuildTime,
    instanceId,
    schemaVersion,
    sessions,
    sessionsHasMore,
    sessionsLoadingMore,
    sessionId,
    profile,
    usage,
    dailyUsage,
    dailyUsageDate,
    userLimits,
    sessionUsage,
    sendingMessage,
    models,
    selectedModel,
    selectedPersona,
    setSelectedPersona,
    btwOpen,
    btwMessages,
    toggleBtw,
    titleModel,
    chatSettings,
    logLevel,
    systemPromptTimezone,
    showArchivedSessions,
    workspaces,
    activeWorkspaceId,
    attachmentLibrary,
    attachmentLibraryLoading,
    libraryItems,
    libraryLoading,
    toasts,
    aiProviders,
    aiProvidersLoading,
    aiModels,
    aiModelsLoading,
    encryptionKeyReady,
    isAdmin,
    canManageAi,
    limitsEnabled,
    adminUsers,
    adminUsersLoading,
    initialize,
    loginWithPassword,
    loginWithPreviewPassword,
    logout,
    loadMoreSessions,
    selectSession,
    clearSession,
    sendMessage,
    refreshProfile,
    updateProfile,
    uploadAvatar,
    refreshUsage,
    syncUsageAggregate,
    refreshModels,
    setSelectedModel,
    setTitleModel,
    setChatSettings,
    setLogLevel,
    setSystemPromptTimezone,
    setShowArchivedSessions,
    refreshWorkspaces,
    createWorkspace,
    renameWorkspace,
    archiveWorkspace,
    activateWorkspace,
    renameSession,
    autoGenerateSessionTitle,
    archiveSession,
    pinSession,
    listShares,
    createShare,
    updateShare,
    deleteShare,
    refreshAttachmentLibrary,
    deleteAttachment,
    refreshLibrary,
    uploadLibraryFile,
    deleteLibraryItem,
    refreshAiProviders,
    createAiProvider,
    updateAiProvider,
    deleteAiProvider,
    testAiProvider,
    refreshAiModels,
    createAiModel,
    updateAiModel,
    deleteAiModel,
    fetchUpstreamModels,
    refreshAdminUsers,
    updateUserPermissions,
    updateUserBudget,
    dismissToast,
    pushToast,
  } = useStore(
    useShallow((state) => ({
      theme: state.profile?.theme || "ethereal-light",
      authReady: state.authReady,
      authLoading: state.authLoading,
      authenticated: state.authenticated,
      accessDenied: state.accessDenied,
      accessDeniedMessage: state.accessDeniedMessage,
      setAccessDenied: state.setAccessDenied,
      previewMode: state.previewMode,
      backendBuildHash: state.backendBuildHash,
      backendBuildTime: state.backendBuildTime,
      instanceId: state.instanceId,
      schemaVersion: state.schemaVersion,
      sessions: state.sessions,
      sessionsHasMore: state.sessionsHasMore,
      sessionsLoadingMore: state.sessionsLoadingMore,
      loadMoreSessions: state.loadMoreSessions,
      syncUsageAggregate: state.syncUsageAggregate,
      sessionId: state.sessionId,
      profile: state.profile,
      usage: state.usage,
      dailyUsage: state.dailyUsage,
      dailyUsageDate: state.dailyUsageDate,
      userLimits: state.userLimits,
      sessionUsage: state.sessionUsage,
      sendingMessage: state.sendingMessage,
      models: state.models,
      selectedModel: state.selectedModel,
      selectedPersona: state.selectedPersona,
      setSelectedPersona: state.setSelectedPersona,
      btwOpen: state.btwOpen,
      btwMessages: state.btwMessages,
      toggleBtw: state.toggleBtw,
      titleModel: state.titleModel,
      chatSettings: state.chatSettings,
      logLevel: state.logLevel,
      systemPromptTimezone: state.systemPromptTimezone,
      showArchivedSessions: state.showArchivedSessions,
      workspaces: state.workspaces,
      activeWorkspaceId: state.activeWorkspaceId,
      attachmentLibrary: state.attachmentLibrary,
      attachmentLibraryLoading: state.attachmentLibraryLoading,
      libraryItems: state.libraryItems,
      libraryLoading: state.libraryLoading,
      aiProviders: state.aiProviders,
      aiProvidersLoading: state.aiProvidersLoading,
      aiModels: state.aiModels,
      aiModelsLoading: state.aiModelsLoading,
      encryptionKeyReady: state.encryptionKeyReady,
      isAdmin: state.isAdmin,
      canManageAi: state.canManageAi,
      limitsEnabled: state.limitsEnabled,
      adminUsers: state.adminUsers,
      adminUsersLoading: state.adminUsersLoading,
      toasts: state.toasts,
      initialize: state.initialize,
      loginWithPassword: state.loginWithPassword,
      loginWithPreviewPassword: state.loginWithPreviewPassword,
      logout: state.logout,
      selectSession: state.selectSession,
      clearSession: state.clearSession,
      sendMessage: state.sendMessage,
      refreshProfile: state.refreshProfile,
      updateProfile: state.updateProfile,
      uploadAvatar: state.uploadAvatar,
      refreshUsage: state.refreshUsage,
      refreshModels: state.refreshModels,
      setSelectedModel: state.setSelectedModel,
      setTitleModel: state.setTitleModel,
      setChatSettings: state.setChatSettings,
      setLogLevel: state.setLogLevel,
      setSystemPromptTimezone: state.setSystemPromptTimezone,
      setShowArchivedSessions: state.setShowArchivedSessions,
      refreshWorkspaces: state.refreshWorkspaces,
      createWorkspace: state.createWorkspace,
      renameWorkspace: state.renameWorkspace,
      archiveWorkspace: state.archiveWorkspace,
      activateWorkspace: state.activateWorkspace,
      renameSession: state.renameSession,
      autoGenerateSessionTitle: state.autoGenerateSessionTitle,
      archiveSession: state.archiveSession,
      pinSession: state.pinSession,
      listShares: state.listShares,
      createShare: state.createShare,
      updateShare: state.updateShare,
      deleteShare: state.deleteShare,
      refreshAttachmentLibrary: state.refreshAttachmentLibrary,
      deleteAttachment: state.deleteAttachment,
      refreshLibrary: state.refreshLibrary,
      uploadLibraryFile: state.uploadLibraryFile,
      deleteLibraryItem: state.deleteLibraryItem,
      refreshAiProviders: state.refreshAiProviders,
      createAiProvider: state.createAiProvider,
      updateAiProvider: state.updateAiProvider,
      deleteAiProvider: state.deleteAiProvider,
      testAiProvider: state.testAiProvider,
      refreshAiModels: state.refreshAiModels,
      createAiModel: state.createAiModel,
      updateAiModel: state.updateAiModel,
      deleteAiModel: state.deleteAiModel,
      fetchUpstreamModels: state.fetchUpstreamModels,
      refreshAdminUsers: state.refreshAdminUsers,
      updateUserPermissions: state.updateUserPermissions,
      updateUserBudget: state.updateUserBudget,
      dismissToast: state.dismissToast,
      pushToast: state.pushToast,
    })),
  );

  // Close session action menu on outside click or Escape
  useEffect(() => {
    if (!menuSessionId) return;
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest(".arona-session-menu") || target?.closest(".arona-session-menu-btn")) {
        return;
      }
      setMenuSessionId(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuSessionId(null);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuSessionId]);

  useEffect(() => {
    if (IS_CLERK_AVAILABLE && clerkIsLoaded !== undefined) {
      if (!clerkIsLoaded) return;
      const currentIsSignedIn = Boolean(clerkIsSignedIn);
      const prev = lastAuthInitializedRef.current;
      if (prev && prev.isLoaded && prev.isSignedIn === currentIsSignedIn) return;
      lastAuthInitializedRef.current = { isLoaded: true, isSignedIn: currentIsSignedIn };
      void initialize(getToken);
    } else {
      if (lastAuthInitializedRef.current) return;
      lastAuthInitializedRef.current = { isLoaded: true, isSignedIn: false };
      void initialize(undefined);
    }
  }, [initialize, getToken, clerkIsLoaded, clerkIsSignedIn]);

  useEffect(() => {
    useStore.setState({ clerkGetToken: getToken ?? null });
  }, [getToken]);

  useEffect(() => {
    if (authReady) {
      setLoadError(null);
      return;
    }
    const timer = window.setTimeout(() => {
      if (!authReady) {
        if (IS_CLERK_AVAILABLE && !clerkIsLoaded) {
          setLoadError("认证服务（Clerk）响应超时，请检查网络连接或暂时关闭广告拦截插件后重试。");
        } else {
          setLoadError("什亭之匣终端初始化超时，请检查网络连接或刷新页面重试。");
        }
      }
    }, 12000);
    return () => window.clearTimeout(timer);
  }, [authReady, clerkIsLoaded]);

  useEffect(() => {
    const sessionList = sessionListRef.current;
    if (!sessionList) return;
    const updateHeight = () => {
      setSessionListMetrics((current) => ({
        ...current,
        height: sessionList.clientHeight,
        scrollTop: sessionList.scrollTop,
      }));
    };
    updateHeight();
    const resizeObserver = new ResizeObserver(updateHeight);
    resizeObserver.observe(sessionList);
    return () => resizeObserver.disconnect();
  }, [authenticated, sidebarOpen]);

  useEffect(() => {
    return () => {
      if (sessionListScrollFrameRef.current !== null) {
        window.cancelAnimationFrame(sessionListScrollFrameRef.current);
      }
    };
  }, []);

  const handleSessionListScroll = useCallback((event: UIEvent<HTMLDivElement>) => {
    sessionListScrollTopRef.current = event.currentTarget.scrollTop;
    if (sessionListScrollFrameRef.current !== null) return;
    sessionListScrollFrameRef.current = window.requestAnimationFrame(() => {
      sessionListScrollFrameRef.current = null;
      const nextScrollTop = sessionListScrollTopRef.current;
      setSessionListMetrics((current) =>
        current.scrollTop === nextScrollTop ? current : { ...current, scrollTop: nextScrollTop },
      );
    });
  }, []);

  const filteredSessions = useMemo(() => {
    const q = sessionSearch.trim().toLowerCase();
    if (!q) return sessions;
    return sessions.filter((s) => (s.title || "未命名对话").toLowerCase().includes(q));
  }, [sessions, sessionSearch]);

  const virtualSessionList = useMemo(() => {
    const totalHeight =
      filteredSessions.length === 0 ? 0 : filteredSessions.length * SESSION_LIST_ITEM_STRIDE - SESSION_LIST_ITEM_GAP;
    const viewportHeight = sessionListMetrics.height || SESSION_LIST_ITEM_STRIDE * 12;
    const startIndex = Math.max(0, Math.floor(sessionListMetrics.scrollTop / SESSION_LIST_ITEM_STRIDE) - SESSION_LIST_OVERSCAN);
    const visibleCount = Math.ceil(viewportHeight / SESSION_LIST_ITEM_STRIDE) + SESSION_LIST_OVERSCAN * 2;
    const endIndex = Math.min(filteredSessions.length, startIndex + visibleCount);

    return {
      items: filteredSessions.slice(startIndex, endIndex),
      offsetY: startIndex * SESSION_LIST_ITEM_STRIDE,
      totalHeight,
    };
  }, [sessionListMetrics.height, sessionListMetrics.scrollTop, filteredSessions]);

  const handlePasswordLogin = useCallback(
    async (password: string) => {
      const previewPassword = PREVIEW_PASSWORD;
      if (previewPassword && password.trim() === previewPassword) {
        loginWithPreviewPassword();
        return;
      }
      try {
        await loginWithPassword(password);
      } catch {
        // store already notifies
      }
    },
    [loginWithPassword, loginWithPreviewPassword],
  );

  const syncRouteToState = useCallback(async () => {
    const route = parseChatRoute(window.location.pathname);
    if (!route || route.kind === "new") {
      clearSession();
      if (window.location.pathname !== CHAT_NEW_PATH) {
        window.history.replaceState(null, "", CHAT_NEW_PATH);
      }
      return;
    }
    try {
      await selectSession(route.sessionId);
    } catch {
      clearSession();
      window.history.replaceState(null, "", CHAT_NEW_PATH);
    }
  }, [clearSession, selectSession]);

  useEffect(() => {
    if (!authReady || authenticated) return;
    const params = new URLSearchParams(window.location.search);
    const autologin = params.get("autologin");
    const password = params.get("password");
    if (autologin === "1" && password) {
      void handlePasswordLogin(password);
      params.delete("autologin");
      params.delete("password");
      const nextSearch = params.toString();
      const nextPath = window.location.pathname + (nextSearch ? `?${nextSearch}` : "");
      window.history.replaceState(null, "", nextPath);
    }
  }, [authReady, authenticated, handlePasswordLogin]);

  useEffect(() => {
    if (!authReady || !authenticated) {
      routeSyncReadyRef.current = false;
      return;
    }
    if (routeSyncReadyRef.current) return;
    void syncRouteToState().finally(() => {
      routeSyncReadyRef.current = true;
    });
  }, [authReady, authenticated, syncRouteToState]);

  useEffect(() => {
    if (!authReady || !authenticated || !routeSyncReadyRef.current) return;
    const onPopState = () => void syncRouteToState();
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [authReady, authenticated, syncRouteToState]);

  useEffect(() => {
    if (!authReady || !authenticated || !routeSyncReadyRef.current) return;
    const targetPath = sessionId ? `/chat/${encodeURIComponent(sessionId)}` : CHAT_NEW_PATH;
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, "", targetPath);
    }
  }, [authReady, authenticated, sessionId]);

  useEffect(() => {
    if (!settingsOpen || !authenticated) return;
    void Promise.all([
      refreshProfile(),
      refreshUsage(),
      refreshModels(),
      refreshWorkspaces(true),
      refreshAiProviders(),
      refreshAiModels(),
    ]);
  }, [settingsOpen, authenticated, refreshProfile, refreshUsage, refreshModels, refreshWorkspaces, refreshAiProviders, refreshAiModels]);

  // Warm BA-Motion 1.0.0 textures, fonts, and lazy workspace chunks immediately on mount.
  useEffect(() => {
    void ensurePreloaded();
  }, [ensurePreloaded]);

  // Reset workspace entry state when signed out so subsequent login replays cleanly.
  useEffect(() => {
    if (authReady && !authenticated) {
      hasPlayedEntryAnimation.current = false;
      pendingPersonaRef.current = null;
      setWorkspaceEntered(false);
    }
  }, [authReady, authenticated]);

  // Play official BA-Motion 1.0.0 startup transition once on workspace entry (native 1.0s speed).
  // Keep BootLoader / AuthPanel visible until onCovered (frame 34/35 opaque sigil cover), then
  // reveal the preloaded main workspace underneath so startup is smooth and never rushed.
  useEffect(() => {
    if (!bootComplete || !authReady || !authenticated || workspaceEntered || hasPlayedEntryAnimation.current) return;
    hasPlayedEntryAnimation.current = true;
    const variant: "arona" | "plana" = selectedPersona === "plana" ? "plana" : "arona";
    let swapped = false;
    const revealWorkspace = async () => {
      if (swapped) return;
      swapped = true;
      await ensurePreloaded();
      setWorkspaceEntered(true);
      await waitTwoFrames();
    };
    setCurtainState({
      kind: "entry",
      variant,
      speed: 1,
      key: Date.now(),
      onCovered: revealWorkspace,
    });
  }, [bootComplete, authReady, authenticated, workspaceEntered, selectedPersona, ensurePreloaded]);

  const handlePersonaChange = useCallback(
    (next: ChatPersona) => {
      const currentEffective = pendingPersonaRef.current ?? selectedPersona;
      if (currentEffective === next) return;
      const shouldCurtain = next === "plana" || (next === "arona" && currentEffective === "plana");
      if (!shouldCurtain) {
        pendingPersonaRef.current = null;
        setSelectedPersona(next);
        return;
      }
      pendingPersonaRef.current = next;
      let swapped = false;
      const applyPersona = () => {
        if (swapped) return;
        swapped = true;
        pendingPersonaRef.current = null;
        setSelectedPersona(next);
      };
      setCurtainState({
        kind: "persona",
        variant: next === "plana" ? "plana" : "arona",
        speed: 1,
        key: Date.now(),
        onCovered: applyPersona,
      });
    },
    [selectedPersona, setSelectedPersona],
  );

  const triggerNewSession = useCallback(() => {
    clearSession();
    setDailyOpen(false);
    setMenuSessionId(null);
    if (window.matchMedia("(max-width: 1079px)").matches) {
      setSidebarOpen(false);
    }
  }, [clearSession]);

  const handleStartDailyTask = useCallback(
    (prompt: string) => {
      setDailyOpen(false);
      void sendMessage(prompt);
    },
    [sendMessage],
  );

  // Global Ctrl/Cmd + K shortcut for New Chat
  useEffect(() => {
    if (!authenticated) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || document.querySelector("dialog[open]")) return;
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        triggerNewSession();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [authenticated, triggerNewSession]);

  const closeRenameDialog = () => {
    setRenameSessionTarget(null);
    setRenameTitleInput("");
  };

  const handleRenameSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!renameSessionTarget) return;
    const nextTitle = renameTitleInput.trim();
    const currentTitle = renameSessionTarget.title.trim();
    if (!nextTitle) {
      pushToast("对话标题不能为空。", "error");
      return;
    }
    if (nextTitle === currentTitle) {
      closeRenameDialog();
      return;
    }
    try {
      await renameSession(renameSessionTarget.id, nextTitle);
      pushToast("已重命名对话。", "success");
      closeRenameDialog();
    } catch (error) {
      pushToast(error instanceof Error ? error.message : "重命名失败。", "error");
    }
  };

  const handleBootComplete = useCallback(() => setBootComplete(true), []);

  const openLibraryModal = useCallback(() => {
    setSettingsOpen(false);
    setAttachmentLibraryOpen(false);
    setLibraryOpen(true);
    void refreshLibrary().catch((error) => {
      pushToast(error instanceof Error ? error.message : "刷新资料库失败。", "error");
    });
  }, [refreshLibrary, pushToast]);

  const openAttachmentsModal = useCallback(() => {
    setSettingsOpen(false);
    setLibraryOpen(false);
    setAttachmentLibraryOpen(true);
    void refreshAttachmentLibrary().catch((error) => {
      pushToast(error instanceof Error ? error.message : "刷新附件列表失败。", "error");
    });
  }, [refreshAttachmentLibrary, pushToast]);

  const shellClassName = [
    "ba-theme",
    "ba-shell",
    "arona-app",
    profile?.dynamic_background === false ? "ba-motion-paused" : "",
    theme === "ethereal-dark" ? "arona-night" : "",
    previewMode ? "is-preview" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const renderCurtain = curtainState ? (
    <BaTransitionCurtain
      key={curtainState.key}
      variant={curtainState.variant}
      speed={curtainState.speed}
      onCovered={curtainState.onCovered}
      onDone={() => {
        if (curtainState.kind === "persona") {
          pendingPersonaRef.current = null;
        }
        setCurtainState(null);
      }}
    />
  ) : null;

  if (!bootComplete || !authReady) {
    if (loadError) {
      return (
        <>
          <div className="ba-theme ba-shell arona-app ba-motion-paused" data-ba-effects="3">
            <BaUpstreamClickBridge enabled />
            <div className="arona-auth-screen">
              <div className="ba-panel arona-auth-card" style={{ textAlign: "center" }}>
                <img src="/ba/arona-logo.jpg" alt="阿罗娜" className="arona-profile-avatar" style={{ margin: "0 auto 1rem" }} />
                <h1 className="ba-heading" style={{ fontSize: "1.45rem" }}>初始化超时</h1>
                <p className="ba-help" style={{ margin: "1rem 0 1.4rem" }}>{loadError}</p>
                <div style={{ display: "flex", gap: "0.75rem", justifyContent: "center", flexWrap: "wrap" }}>
                  <button type="button" className="ba-button" onClick={() => window.location.reload()}>
                    刷新页面
                  </button>
                  {isPreviewAvailable() ? (
                    <button
                      type="button"
                      className="ba-button ba-button--secondary"
                      onClick={() => {
                        useStore.setState({ authReady: true, authenticated: true, previewMode: true });
                        sessionStorage.setItem("arona-chat.preview-mode", "1");
                        window.location.reload();
                      }}
                    >
                      进入本地预览
                    </button>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
          {renderCurtain}
        </>
      );
    }

    return (
      <>
        <div className="ba-theme ba-shell arona-app ba-motion-paused" data-ba-effects="3">
          <BootLoader onComplete={handleBootComplete} preload={ensurePreloaded} />
        </div>
        {renderCurtain}
      </>
    );
  }

  if (accessDenied) {
    return (
      <>
        <div className="ba-theme ba-shell arona-app ba-motion-paused" data-ba-effects="3">
          <BaUpstreamClickBridge enabled />
          <div className="arona-auth-screen">
            <div className="ba-panel arona-auth-card" style={{ textAlign: "center" }}>
              <img src="/ba/arona-logo.jpg" alt="阿罗娜" className="arona-profile-avatar" style={{ margin: "0 auto 1rem" }} />
              <h1 className="ba-heading" style={{ fontSize: "1.45rem" }}>访问受限</h1>
              <p className="ba-help" style={{ margin: "1rem 0 1.4rem" }}>
                {accessDeniedMessage || "当前账号不在允许访问的名单中。"}
              </p>
              <button
                type="button"
                className="ba-button"
                onClick={async () => {
                  try {
                    if (signOut) await signOut();
                  } catch {}
                  setAccessDenied(false);
                }}
              >
                重新登录
              </button>
            </div>
          </div>
          <ToastStack toasts={toasts} dismissToast={dismissToast} />
        </div>
        {renderCurtain}
      </>
    );
  }

  if (!authenticated) {
    sawAuthPanelRef.current = true;
    return (
      <>
        <div className="ba-theme ba-shell arona-app" data-ba-effects="3">
          <BaUpstreamClickBridge enabled />
          <Suspense fallback={<BootLoader onComplete={() => {}} />}>
            <AuthPanel loading={authLoading} onPasswordLogin={handlePasswordLogin} previewAvailable={isPreviewAvailable()} />
          </Suspense>
          <ToastStack toasts={toasts} dismissToast={dismissToast} />
        </div>
        {renderCurtain}
      </>
    );
  }

  if (!workspaceEntered) {
    return (
      <>
        <div className="ba-theme ba-shell arona-app ba-motion-paused" data-ba-effects="3">
          {sawAuthPanelRef.current ? (
            <Suspense fallback={<BootLoader onComplete={() => {}} />}>
              <AuthPanel loading onPasswordLogin={handlePasswordLogin} previewAvailable={isPreviewAvailable()} />
            </Suspense>
          ) : (
            <BootLoader onComplete={() => {}} />
          )}
        </div>
        {renderCurtain}
      </>
    );
  }

  const activeSessionTitle = dailyOpen
    ? "日常任务板"
    : sessions.find((session) => session.id === sessionId)?.title || "新对话";
  const activeWorkspaceName = workspaces.find((workspace) => workspace.id === activeWorkspaceId)?.name || "默认工作区";
  const uiMode = profile?.ui_mode === "classic" ? "classic" : "interactive";

  return (
    <>
      <div data-persona={selectedPersona} data-ui-mode={uiMode} data-ba-effects="3" className={shellClassName}>
      <BaUpstreamClickBridge enabled />

      {previewMode ? (
        <div className="arona-preview-banner" role="status" aria-live="polite">
          本地预览 · 回复为预设示例，未连接模型
        </div>
      ) : null}

      <div className="arona-workspace-frame">
        {/* Narrow-viewport sidebar backdrop (same stacking context as floating sidebar, strictly behind it) */}
        <button
          type="button"
          className={`arona-sidebar-mask${sidebarOpen ? " is-visible" : ""}`}
          aria-label="关闭侧栏遮罩"
          tabIndex={sidebarOpen ? 0 : -1}
          onClick={() => setSidebarOpen(false)}
        />

        <aside
          ref={(node) => {
            if (node) node.inert = !sidebarOpen;
          }}
          id="chat-history"
          aria-label="会话历史"
          aria-hidden={!sidebarOpen}
          className={`arona-sidebar${sidebarOpen ? " is-open" : ""}`}
        >
          <header className="arona-sidebar__head">
            <div className="arona-sidebar__profile">
              <SenseiAvatar avatarUrl={profile?.avatar_url} alt="老师头像" className="arona-sidebar__avatar" />
              <div>
                <strong>{profile?.username || "老师"}</strong>
                <span>SCHALE 终端</span>
              </div>
            </div>
            <button
              type="button"
              className="ba-button ba-button--ghost ba-button--icon ba-button--sm"
              onClick={() => setSidebarOpen(false)}
              aria-label="关闭侧栏"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>

          <div className="arona-sidebar__search">
            <Search size={14} aria-hidden="true" className="arona-sidebar__search-icon" />
            <input
              type="search"
              className="ba-input"
              value={sessionSearch}
              onChange={(e) => setSessionSearch(e.target.value)}
              placeholder="筛选历史会话…"
              aria-label="筛选历史会话"
            />
          </div>

          <div className="arona-sidebar__section-label">
            <span>历史对话</span>
            <span>{filteredSessions.length}</span>
          </div>

          <div ref={sessionListRef} className="arona-session-list" onScroll={handleSessionListScroll}>
            {filteredSessions.length > 0 ? (
              <>
                <div className="arona-session-spacer" style={{ height: virtualSessionList.totalHeight }}>
                  <div className="arona-session-window" style={{ transform: `translateY(${virtualSessionList.offsetY}px)` }}>
                    {virtualSessionList.items.map((session) => (
                      <div key={session.id} className={`arona-session-item${session.id === sessionId ? " is-active" : ""}`}>
                        <button
                          type="button"
                          className="arona-session-item__main"
                          aria-current={session.id === sessionId ? "page" : undefined}
                          onClick={() => {
                            setMenuSessionId(null);
                            setDailyOpen(false);
                            void selectSession(session.id);
                            if (window.matchMedia("(max-width: 1079px)").matches) {
                              setSidebarOpen(false);
                            }
                          }}
                        >
                          <span className="arona-session-item__title">
                            {session.parent_session_id ? (
                              <GitBranch size={12} className="arona-session-fork-icon" aria-label="分支会话" />
                            ) : null}
                            <span>{session.title || "未命名对话"}</span>
                          </span>
                          {session.pinned_at ? <Pin size={12} className="arona-session-pin" aria-hidden="true" /> : null}
                        </button>
                        <button
                          type="button"
                          className="arona-session-menu-btn"
                          aria-label="会话操作"
                          aria-expanded={menuSessionId === session.id}
                          aria-controls={`session-menu-${session.id}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            setMenuSessionId((current) => (current === session.id ? null : session.id));
                          }}
                        >
                          <MoreHorizontal size={15} aria-hidden="true" />
                        </button>

                        {menuSessionId === session.id ? (
                          <div
                            id={`session-menu-${session.id}`}
                            role="menu"
                            aria-label={`${session.title || "未命名对话"} 操作`}
                            className="ba-menu arona-session-menu"
                            onClick={(event) => event.stopPropagation()}
                          >
                            <button
                              type="button"
                              role="menuitem"
                              className="ba-menu__item"
                              onClick={() => {
                                setMenuSessionId(null);
                                if (window.innerWidth < 1080) setSidebarOpen(false);
                                setShareModalTarget({ id: session.id, title: session.title || "未命名对话" });
                              }}
                            >
                              分享只读链接
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="ba-menu__item"
                              onClick={() => {
                                setMenuSessionId(null);
                                void autoGenerateSessionTitle(session.id).catch((error) => {
                                  pushToast(error instanceof Error ? error.message : "自动命名失败。", "error");
                                });
                              }}
                            >
                              自动生成标题
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="ba-menu__item"
                              onClick={() => {
                                setMenuSessionId(null);
                                const currentTitle = (session.title || "").trim();
                                setRenameSessionTarget({ id: session.id, title: currentTitle });
                                setRenameTitleInput(currentTitle || "新对话");
                              }}
                            >
                              重命名对话
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="ba-menu__item"
                              onClick={() => {
                                setMenuSessionId(null);
                                void pinSession(session.id, !session.pinned_at);
                              }}
                            >
                              {session.pinned_at ? "取消置顶" : "置顶对话"}
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              className="ba-menu__item"
                              onClick={() => {
                                setMenuSessionId(null);
                                void archiveSession(session.id, !session.archived_at);
                              }}
                            >
                              {session.archived_at ? "取消归档" : "归档对话"}
                            </button>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>

                {sessionsHasMore && !sessionSearch.trim() ? (
                  <button
                    type="button"
                    className="ba-button ba-button--secondary ba-button--flat ba-button--sm ba-button--block"
                    style={{ marginTop: "0.5rem" }}
                    disabled={sessionsLoadingMore}
                    onClick={() => void loadMoreSessions()}
                  >
                    {sessionsLoadingMore ? "加载中…" : "加载更多会话"}
                  </button>
                ) : null}
              </>
            ) : (
              <div className="ba-content-empty" style={{ margin: "0.5rem 0" }}>
                {sessionSearch.trim() ? "没有匹配的会话记录" : "点击底栏「新对话」开始聊天"}
              </div>
            )}
          </div>

          <footer className="arona-sidebar__foot">
            <span>SHITTIM ARCHIVE</span>
            <svg className="ba-motifs" viewBox="0 0 88 18" aria-hidden="true" focusable="false">
              <use href="/ba-next/navigation.svg#motifs" />
            </svg>
          </footer>
        </aside>

        <main className="arona-main">
          <BaHeader
            title={activeSessionTitle}
            workspace={activeWorkspaceName}
            persona={selectedPersona}
            onPersonaChange={handlePersonaChange}
            onSettings={() => {
              setSettingsOpen(true);
              setAttachmentLibraryOpen(false);
              setLibraryOpen(false);
            }}
            onHelp={() => setHelpOpen(true)}
            sending={sendingMessage}
          />

          <Suspense fallback={<div className="arona-chat-loading"><span className="ba-spinner" /></div>}>
            <div className={`arona-main-body${btwOpen ? " is-btw-open" : ""}`}>
              <section aria-label={dailyOpen ? "日常任务工作区" : "对话工作区"} className="arona-chat-shell">
                {dailyOpen ? (
                  <DailyView
                    persona={selectedPersona}
                    sending={sendingMessage}
                    onClose={() => setDailyOpen(false)}
                    onStartTask={handleStartDailyTask}
                  />
                ) : (
                  <>
                    <ChatSession />
                    <ChatInputArea />
                  </>
                )}
              </section>
              <BtwDrawer />
            </div>
          </Suspense>
        </main>
      </div>

      {/* Full-width bottom action dock flush with window bottom/left/right edges, independent of floating sidebar */}
      <Suspense fallback={null}>
        <BottomDock
          sidebarOpen={sidebarOpen}
          dailyOpen={dailyOpen}
          btwOpen={btwOpen}
          btwBadgeCount={btwMessages.length}
          onToggleSidebar={() => setSidebarOpen((current) => !current)}
          onNewSession={triggerNewSession}
          onToggleDaily={() => setDailyOpen((current) => !current)}
          onOpenLibrary={openLibraryModal}
          onOpenAttachments={openAttachmentsModal}
          onToggleBtw={toggleBtw}
        />
      </Suspense>

      <BaHelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />

      <Suspense fallback={null}>
        {settingsOpen && (
          <SettingsPanel
            open={settingsOpen}
            profile={profile}
            usage={usage}
            sessionUsage={sessionUsage}
            dailyUsage={dailyUsage}
            dailyUsageDate={dailyUsageDate}
            userLimits={userLimits}
            models={models}
            selectedModel={selectedModel}
            titleModel={titleModel}
            chatSettings={chatSettings}
            logLevel={logLevel}
            systemPromptTimezone={systemPromptTimezone}
            showArchivedSessions={showArchivedSessions}
            workspaces={workspaces}
            activeWorkspaceId={activeWorkspaceId}
            loading={authLoading}
            backendBuildHash={backendBuildHash}
            backendBuildTime={backendBuildTime}
            instanceId={instanceId}
            schemaVersion={schemaVersion}
            onClose={() => setSettingsOpen(false)}
            onSaveProfile={async (payload) => {
              try {
                await updateProfile(payload);
                pushToast("已保存个人偏好。", "success");
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "保存偏好失败。", "error");
              }
            }}
            onUploadAvatar={async (file) => {
              try {
                await uploadAvatar(file);
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "上传头像失败。", "error");
              }
            }}
            onSelectModel={async (nextModel) => {
              try {
                await setSelectedModel(nextModel);
                pushToast("已切换当前对话模型。", "success");
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "切换模型失败。", "error");
              }
            }}
            onSetTitleModel={async (nextModel) => {
              try {
                await setTitleModel(nextModel);
                pushToast("已更新标题生成模型。", "success");
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "更新标题模型失败。", "error");
              }
            }}
            onSaveChatSettings={async (payload) => {
              try {
                await setChatSettings(payload);
                pushToast("已更新生成参数。", "success");
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "更新生成参数失败。", "error");
              }
            }}
            onSetLogLevel={async (level) => {
              try {
                await setLogLevel(level);
                pushToast("已更新日志级别。", "success");
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "更新日志级别失败。", "error");
              }
            }}
            onSetSystemPromptTimezone={async (timezone) => {
              try {
                await setSystemPromptTimezone(timezone);
                pushToast("已更新提示词时区。", "success");
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "更新时区失败。", "error");
              }
            }}
            onSetShowArchivedSessions={async (show) => {
              try {
                await setShowArchivedSessions(show);
                pushToast("已更新归档会话显示设置。", "success");
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "更新设置失败。", "error");
              }
            }}
            onCreateWorkspace={async (name) => {
              try {
                await createWorkspace(name);
                pushToast("已创建工作区。", "success");
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "创建工作区失败。", "error");
              }
            }}
            onRenameWorkspace={async (workspaceId, name) => {
              try {
                await renameWorkspace(workspaceId, name);
                pushToast("已重命名工作区。", "success");
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "重命名工作区失败。", "error");
              }
            }}
            onArchiveWorkspace={async (workspaceId, archived) => {
              try {
                await archiveWorkspace(workspaceId, archived);
                pushToast(archived ? "已归档工作区。" : "已恢复工作区。", "success");
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "更新工作区失败。", "error");
              }
            }}
            onActivateWorkspace={async (workspaceId) => {
              try {
                await activateWorkspace(workspaceId);
                pushToast("已切换工作区。", "success");
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "切换工作区失败。", "error");
              }
            }}
            onSyncUsage={syncUsageAggregate}
            aiProviders={aiProviders}
            aiProvidersLoading={aiProvidersLoading}
            aiModels={aiModels}
            aiModelsLoading={aiModelsLoading}
            encryptionKeyReady={encryptionKeyReady}
            isAdmin={isAdmin}
            canManageAi={canManageAi}
            limitsEnabled={limitsEnabled}
            adminUsers={adminUsers}
            adminUsersLoading={adminUsersLoading}
            onRefreshAdminUsers={refreshAdminUsers}
            onUpdateUserPermissions={updateUserPermissions}
            onUpdateUserBudget={updateUserBudget}
            onCreateAiProvider={createAiProvider}
            onUpdateAiProvider={updateAiProvider}
            onDeleteAiProvider={deleteAiProvider}
            onTestAiProvider={testAiProvider}
            onCreateAiModel={createAiModel}
            onUpdateAiModel={updateAiModel}
            onDeleteAiModel={deleteAiModel}
            onFetchUpstreamModels={fetchUpstreamModels}
            onLogout={async () => {
              try {
                if (signOut) await signOut();
              } catch (error) {
                console.error("Clerk sign out failed:", error);
              } finally {
                logout();
              }
            }}
          />
        )}

        {attachmentLibraryOpen && (
          <AttachmentLibraryPanel
            open={attachmentLibraryOpen}
            loading={attachmentLibraryLoading}
            attachments={attachmentLibrary}
            onClose={() => setAttachmentLibraryOpen(false)}
            onRefresh={async () => {
              try {
                await refreshAttachmentLibrary();
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "刷新附件失败。", "error");
              }
            }}
            onDeleteAttachment={async (attachmentId) => {
              try {
                await deleteAttachment(attachmentId);
                pushToast("已删除附件。", "success");
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "删除附件失败。", "error");
              }
            }}
          />
        )}

        {libraryOpen && (
          <LibraryPanel
            open={libraryOpen}
            loading={libraryLoading}
            items={libraryItems}
            onClose={() => setLibraryOpen(false)}
            onRefresh={async () => {
              try {
                await refreshLibrary();
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "刷新资料库失败。", "error");
              }
            }}
            onUploadFiles={async (files) => {
              try {
                await Promise.all(files.map((file) => uploadLibraryFile(file)));
                await refreshLibrary();
                pushToast("文件已上传至资料库。", "success");
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "上传文件失败。", "error");
              }
            }}
            onDeleteItem={async (attachmentId) => {
              try {
                await deleteLibraryItem(attachmentId);
                pushToast("已从资料库删除文件。", "success");
              } catch (error) {
                pushToast(error instanceof Error ? error.message : "删除文件失败。", "error");
              }
            }}
          />
        )}
      </Suspense>

      {shareModalTarget && (
        <Suspense fallback={null}>
          <ShareModal
            sessionId={shareModalTarget.id}
            sessionTitle={shareModalTarget.title}
            userTheme={profile?.theme || "ethereal-light"}
            onClose={() => setShareModalTarget(null)}
            listShares={listShares}
            createShare={createShare}
            updateShare={updateShare}
            deleteShare={deleteShare}
            pushToast={pushToast}
          />
        </Suspense>
      )}

      <BaDialog
        open={Boolean(renameSessionTarget)}
        title="重命名对话"
        closeLabel="关闭重命名弹窗"
        onClose={closeRenameDialog}
        footer={
          <>
            <button type="button" className="ba-button ba-button--secondary" onClick={closeRenameDialog}>
              取消
            </button>
            <button type="submit" form="arona-rename-session-form" className="ba-button ba-button--accent">
              保存
            </button>
          </>
        }
      >
        <form id="arona-rename-session-form" onSubmit={(event) => void handleRenameSubmit(event)}>
          <label htmlFor="ba-rename-conversation-input" className="ba-field">
            <span>对话标题</span>
            <input
              id="ba-rename-conversation-input"
              type="text"
              className="ba-input"
              value={renameTitleInput}
              onChange={(event) => setRenameTitleInput(event.target.value)}
              maxLength={SESSION_TITLE_MAX_LENGTH}
              autoFocus
            />
          </label>
        </form>
      </BaDialog>

      <ToastStack toasts={toasts} dismissToast={dismissToast} />
      </div>
      {renderCurtain}
    </>
  );
}

export default App;
