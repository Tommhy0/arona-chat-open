import { SignIn, SignUp, useAuth } from "@clerk/clerk-react";
import { useState } from "react";
import { Lock } from "lucide-react";
import { IS_CLERK_AVAILABLE } from "../config";

type AuthPanelProps = {
  loading: boolean;
  previewAvailable: boolean;
  onPasswordLogin: (password: string) => Promise<void>;
};

type ClerkMode = "signin" | "signup";

const clerkAppearance = {
  variables: {
    colorPrimary: "#72DAFF",
    colorText: "#2D4664",
    colorBackground: "transparent",
  },
  elements: {
    card: { boxShadow: "none", backgroundColor: "transparent" },
    header: { display: "none" },
    footer: { display: "none" },
  },
} as const;

export const AuthPanel = ({ loading, previewAvailable, onPasswordLogin }: AuthPanelProps) => {
  const [password, setPassword] = useState("");
  const [clerkMode, setClerkMode] = useState<ClerkMode>("signin");
  const clerk = IS_CLERK_AVAILABLE ? useAuth() : null;
  const isClerkAvailable = Boolean(clerk);

  return (
    <div className="arona-auth-screen">
      <section className="ba-panel arona-auth-card" aria-label="登录 Arona Chat">
        <div className="arona-auth-logo-wrap">
          <img
            data-ba-brand-logo="true"
            src="/ba-next/brand-logo/arona-chat-logo.png"
            alt="Arona Chat"
            className="arona-auth-logo"
          />
        </div>
        <p className="ba-eyebrow" style={{ textAlign: "center" }}>SHITTIM CHEST · SCHALE TERMINAL</p>

        {previewAvailable ? (
          <div className="arona-auth-preview-block">
            <div className="ba-option-note">
              本地预览构建 — 输入预览访问密码即可体验完整界面与人设切换（不连接远端模型）。
            </div>
            <label className="ba-field">
              <span>访问密码</span>
              <input
                type="password"
                className="ba-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && password.trim()) {
                    void onPasswordLogin(password);
                  }
                }}
                placeholder="输入预览访问密码"
                disabled={loading}
              />
            </label>
            <button
              type="button"
              className="ba-button ba-button--block"
              disabled={loading || !password.trim()}
              onClick={() => void onPasswordLogin(password)}
            >
              <Lock size={16} aria-hidden="true" />
              <span>进入什亭之匣终端</span>
            </button>
            {!isClerkAvailable ? (
              <p className="ba-help" style={{ textAlign: "center", marginTop: "0.6rem" }}>
                当前为纯前端预览模式，Clerk 账号认证已禁用。
              </p>
            ) : null}
          </div>
        ) : null}

        {isClerkAvailable ? (
          <div className="arona-auth-clerk-block">
            <div className="ba-radio-group--segment ba-radio-group--block" role="radiogroup" aria-label="登录或注册">
              <label className="ba-radio ba-radio--segment">
                <input
                  type="radio"
                  name="clerk-mode"
                  checked={clerkMode === "signin"}
                  onChange={() => setClerkMode("signin")}
                />
                <span>登录</span>
              </label>
              <label className="ba-radio ba-radio--segment">
                <input
                  type="radio"
                  name="clerk-mode"
                  checked={clerkMode === "signup"}
                  onChange={() => setClerkMode("signup")}
                />
                <span>注册</span>
              </label>
            </div>
            <div className="arona-clerk-mount">
              {clerkMode === "signin" ? (
                <SignIn routing="virtual" appearance={clerkAppearance} />
              ) : (
                <SignUp routing="virtual" appearance={clerkAppearance} />
              )}
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
};
