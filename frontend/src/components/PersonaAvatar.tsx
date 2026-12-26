import type { ChatPersona } from "@arona-chat/shared";
import { personaName } from "../utils/persona";

const ARONA_AVATAR_SRC = "/ba/arona-logo.jpg";

/**
 * Distinct persona avatars strictly within the BA navy/cyan/white palette
 * (no purple/pink UI violations; Plana purple is reserved solely for the BAMotion curtain).
 */
export function PersonaAvatar({ persona, size = "md" }: { persona?: ChatPersona | null; size?: "sm" | "md" | "lg" }) {
  const sizeClass = size === "lg" ? " is-lg" : size === "sm" ? " is-sm" : "";
  if (persona === "arona" || !persona || persona === "default") {
    if (persona === "arona") {
      return <img className={`arona-avatar${sizeClass}`} src={ARONA_AVATAR_SRC} alt="阿罗娜" />;
    }
    return (
      <span className={`arona-avatar arona-avatar--emblem${sizeClass}`} role="img" aria-label={personaName(persona)}>
        <svg viewBox="0 0 44 44" aria-hidden="true">
          <rect width="44" height="44" rx="10" fill="#EAF4FF" />
          <ellipse cx="22" cy="11.5" rx="13" ry="4.4" fill="none" stroke="#2D4C72" strokeWidth="2.1" />
          <path d="M22 14.5 34.5 34H9.5Z" fill="#72DAFF" fillOpacity=".42" stroke="#2D4C72" strokeWidth="1.8" strokeLinejoin="round" />
          <circle cx="22" cy="27.5" r="2.8" fill="#FFFFFF" stroke="#2D4C72" strokeWidth="1.5" />
        </svg>
      </span>
    );
  }

  // Plana emblem: deep navy & crisp ice-blue geometric halo (strict BA palette, no purple)
  return (
    <span className={`arona-avatar arona-avatar--plana${sizeClass}`} role="img" aria-label="普拉娜">
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <rect width="44" height="44" rx="10" fill="#2D4C72" />
        <ellipse cx="22" cy="12" rx="13" ry="4.2" fill="none" stroke="#72DAFF" strokeWidth="2" />
        <path d="M22 15 34 34H10Z" fill="#FFFFFF" fillOpacity=".14" stroke="#EAF4FF" strokeWidth="1.7" strokeLinejoin="round" />
        <path d="M22 20v10M17 25h10" stroke="#72DAFF" strokeWidth="2" strokeLinecap="round" />
      </svg>
    </span>
  );
}
