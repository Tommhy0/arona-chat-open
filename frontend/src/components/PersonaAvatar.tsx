import type { ChatPersona } from "@arona-chat/shared";
import { personaName } from "../utils/persona";

const ARONA_AVATAR_SRC = "/ba/arona-logo.jpg";
export function PersonaAvatar({ persona }: { persona?: ChatPersona | null }) {
  if (persona === "arona") return <img className="ba-message-avatar" src={ARONA_AVATAR_SRC} alt="Arona" />;
  const plana = persona === "plana";
  return <span className={`ba-message-avatar next-persona-avatar ${plana ? "is-plana" : ""}`} role="img" aria-label={personaName(persona)}>
    <svg viewBox="0 0 44 44" aria-hidden="true"><ellipse cx="22" cy="11" rx="14" ry="5" fill="none" stroke="currentColor" strokeWidth="2"/><path d="M22 14 36 34H8Z" fill="currentColor" fillOpacity=".18" stroke="currentColor" strokeWidth="1.5"/><circle cx="22" cy="27" r="3" fill="currentColor"/></svg>
  </span>;
}

