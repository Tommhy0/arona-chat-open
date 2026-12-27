import { useEffect, useState } from "react";
import type { ChatPersona } from "@arona-chat/shared";
import { getPersonaVisualAsset } from "../utils/personaAssets";
import { personaName } from "../utils/persona";

/**
 * Distinct persona avatars with strict attribution:
 * - Explicit "arona" uses Arona's approved portrait (falls back to Arona cyan emblem on load failure)
 * - Explicit "plana" uses Plana's independent portrait when registered, otherwise Plana's deep-navy emblem
 *   (NEVER tints or reuses Arona's image)
 * - "default" or unset/legacy messages ALWAYS render the neutral SCHALE emblem (never misclassified as Arona/Plana)
 */
export function PersonaAvatar({
  persona,
  size = "md",
}: {
  persona?: ChatPersona | null;
  size?: "sm" | "md" | "lg";
}) {
  const asset = getPersonaVisualAsset(persona);
  const portraitUrl = asset?.portraitUrl ?? null;
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [portraitUrl]);

  const sizeClass = size === "lg" ? " is-lg" : size === "sm" ? " is-sm" : "";

  if (persona === "arona") {
    if (portraitUrl && !imgFailed) {
      return (
        <img
          className={`arona-avatar arona-avatar--arona${sizeClass}`}
          src={portraitUrl}
          alt="阿罗娜"
          data-persona-avatar="arona"
          onError={() => setImgFailed(true)}
        />
      );
    }
    return (
      <span
        className={`arona-avatar arona-avatar--arona${sizeClass}`}
        role="img"
        aria-label="阿罗娜"
        data-persona-avatar="arona"
      >
        <svg viewBox="0 0 44 44" aria-hidden="true">
          <rect width="44" height="44" rx="10" fill="#DFF5FF" />
          <ellipse cx="22" cy="11.5" rx="12.5" ry="4" fill="none" stroke="#36B7ED" strokeWidth="2.4" />
          <circle cx="22" cy="25" r="9" fill="#FFFFFF" stroke="#2D4C72" strokeWidth="1.8" />
          <circle cx="18.8" cy="24.5" r="1.4" fill="#2D4C72" />
          <circle cx="25.2" cy="24.5" r="1.4" fill="#2D4C72" />
        </svg>
      </span>
    );
  }

  if (persona === "plana") {
    if (portraitUrl && !imgFailed) {
      return (
        <img
          className={`arona-avatar arona-avatar--plana${sizeClass}`}
          src={portraitUrl}
          alt="普拉娜"
          data-persona-avatar="plana"
          onError={() => setImgFailed(true)}
        />
      );
    }
    // Plana static emblem fallback (deep navy & ice-blue geometric halo — strictly independent of Arona)
    return (
      <span
        className={`arona-avatar arona-avatar--plana${sizeClass}`}
        role="img"
        aria-label="普拉娜"
        data-persona-avatar="plana"
      >
        <svg viewBox="0 0 44 44" aria-hidden="true">
          <rect width="44" height="44" rx="10" fill="#2D4C72" />
          <ellipse cx="22" cy="12" rx="13" ry="4.2" fill="none" stroke="#72DAFF" strokeWidth="2" />
          <path d="M22 15 34 34H10Z" fill="#FFFFFF" fillOpacity=".14" stroke="#EAF4FF" strokeWidth="1.7" strokeLinejoin="round" />
          <path d="M22 20v10M17 25h10" stroke="#72DAFF" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </span>
    );
  }

  // Neutral SCHALE emblem for "default" or legacy messages without an explicit persona
  return (
    <span
      className={`arona-avatar arona-avatar--emblem${sizeClass}`}
      role="img"
      aria-label={personaName(persona)}
      data-persona-avatar="default"
    >
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <rect width="44" height="44" rx="10" fill="#EAF4FF" />
        <ellipse cx="22" cy="11.5" rx="13" ry="4.4" fill="none" stroke="#2D4C72" strokeWidth="2.1" />
        <path d="M22 14.5 34.5 34H9.5Z" fill="#72DAFF" fillOpacity=".42" stroke="#2D4C72" strokeWidth="1.8" strokeLinejoin="round" />
        <circle cx="22" cy="27.5" r="2.8" fill="#FFFFFF" stroke="#2D4C72" strokeWidth="1.5" />
      </svg>
    </span>
  );
}

export const DEFAULT_SENSEI_AVATAR_URL = "/ba-next/personas/sensei/sensei-default-avatar.png";

/**
 * Sensei avatar: uses user-uploaded custom profile picture when set,
 * otherwise defaults to the bundled Sensei doodle portrait (with neutral SVG fallback on load failure).
 */
export function SenseiAvatar({
  avatarUrl,
  alt = "老师头像",
  className = "arona-avatar",
}: {
  avatarUrl?: string | null;
  alt?: string;
  className?: string;
}) {
  const [customFailed, setCustomFailed] = useState(false);
  const [defaultFailed, setDefaultFailed] = useState(false);

  useEffect(() => {
    setCustomFailed(false);
  }, [avatarUrl]);

  if (avatarUrl && !customFailed) {
    return (
      <img
        src={avatarUrl}
        alt={alt}
        className={className}
        data-sensei-avatar="custom"
        onError={() => setCustomFailed(true)}
      />
    );
  }

  if (!defaultFailed) {
    return (
      <img
        src={DEFAULT_SENSEI_AVATAR_URL}
        alt={alt}
        className={`${className} arona-avatar--sensei`}
        data-sensei-avatar="default"
        onError={() => setDefaultFailed(true)}
      />
    );
  }

  return (
    <span className={`${className} arona-avatar--sensei`} role="img" aria-label={alt} data-sensei-avatar="fallback">
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <rect width="44" height="44" rx="10" fill="#2D4C72" />
        <circle cx="22" cy="17" r="6.8" fill="#EAF4FF" />
        <path d="M10.5 36.5c1.6-6.2 6.2-9.5 11.5-9.5s9.9 3.3 11.5 9.5" fill="#72DAFF" />
      </svg>
    </span>
  );
}
