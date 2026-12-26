import { StrictMode, Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { ClerkProvider } from "@clerk/clerk-react";
import "katex/dist/katex.min.css";
import "./app-ba.css";
import App from "./App.tsx";
import { SharedChatView } from "./components/SharedChatView.tsx";
import { CLERK_PUBLISHABLE_KEY, IS_DESKTOP_APP, PREVIEW_PASSWORD } from "./config";

const shareMatch = /^\/share\/([^/]+)$/.exec(window.location.pathname.replace(/\/+$/, ""));
const shareToken = shareMatch ? decodeURIComponent(shareMatch[1]).trim() : null;

class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean; error: Error | null }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="ba-theme ba-shell arona-app ba-motion-paused">
          <div className="arona-auth-screen">
            <div className="ba-panel arona-auth-card" style={{ textAlign: "center" }}>
              <p className="ba-eyebrow">SHITTIM CHEST · ERROR</p>
              <h1 className="ba-heading" style={{ fontSize: "1.45rem" }}>应用程序发生异常</h1>
              <p className="ba-help" style={{ margin: "1rem 0 1.4rem", wordBreak: "break-word" }}>
                {this.state.error?.message || "启动阶段出现未预期错误。"}
              </p>
              <button type="button" className="ba-button" onClick={() => window.location.reload()}>
                重新加载
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const PUBLISHABLE_KEY = CLERK_PUBLISHABLE_KEY;
const rootElement = document.getElementById("root")!;

if (!IS_DESKTOP_APP && !PUBLISHABLE_KEY && !PREVIEW_PASSWORD) {
  createRoot(rootElement).render(
    <div className="ba-theme ba-shell arona-app ba-motion-paused">
      <div className="arona-auth-screen">
        <div className="ba-panel arona-auth-card" style={{ textAlign: "center" }}>
          <p className="ba-eyebrow">SHITTIM CHEST · CONFIG</p>
          <h1 className="ba-heading" style={{ fontSize: "1.45rem" }}>缺少认证配置</h1>
          <p className="ba-help" style={{ margin: "1rem 0 0.75rem" }}>
            未检测到 <code>VITE_CLERK_PUBLISHABLE_KEY</code> 或本地预览密码。
          </p>
          <div className="ba-option-note" style={{ textAlign: "left" }}>
            本地体验请运行 <code>npm run preview:local</code>，或配置环境变量后重新构建前端。
          </div>
        </div>
      </div>
    </div>,
  );
} else {
  createRoot(rootElement).render(
    <StrictMode>
      <ErrorBoundary>
        {shareToken ? (
          <SharedChatView token={shareToken} />
        ) : PUBLISHABLE_KEY ? (
          <ClerkProvider publishableKey={PUBLISHABLE_KEY} afterSignOutUrl="/">
            <App />
          </ClerkProvider>
        ) : (
          <App />
        )}
      </ErrorBoundary>
    </StrictMode>,
  );
}
