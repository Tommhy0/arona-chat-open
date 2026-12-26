import { ArrowLeft, CalendarCheck2 } from "lucide-react";
import type { ChatPersona } from "@arona-chat/shared";
import { DAILY_TASK_CARDS } from "../constants/dailyTasks";

export interface DailyViewProps {
  persona: ChatPersona;
  sending: boolean;
  onClose: () => void;
  onStartTask: (prompt: string) => void;
}

/**
 * Dedicated independent Daily (日常) page holding the slanted BA starter task cards
 * moved off the centered home screen. Preserves full original quick-launch functionality.
 */
export function DailyView({ persona, sending, onClose, onStartTask }: DailyViewProps) {
  const activePersona: "arona" | "plana" = persona === "plana" ? "plana" : "arona";
  const cards = DAILY_TASK_CARDS[activePersona];

  return (
    <div className="arona-daily-page" data-daily-page="true" data-daily-persona={activePersona}>
      <div className="arona-daily-page__inner">
        <header className="arona-daily-header">
          <div className="arona-daily-header__copy">
            <p className="ba-eyebrow">
              SHITTIM CHEST · {activePersona === "plana" ? "PLANA DAILY" : "ARONA DAILY"}
            </p>
            <h2 className="ba-heading arona-daily-header__title">
              {activePersona === "plana" ? "普拉娜日常任务板" : "阿罗娜日常任务板"}
            </h2>
            <p className="arona-daily-header__sub">
              {activePersona === "plana"
                ? "选择一项日常快捷指令，立即回到主对话区并由普拉娜执行；可在顶部切换阿罗娜查看她的日常。"
                : "挑一项今天的快捷任务开始对话，点击「开始」将直接返回对话区并发送；可在顶部切换普拉娜查看她的日常。"}
            </p>
          </div>

          <button
            type="button"
            className="ba-button ba-button--secondary ba-button--sm arona-daily-back-btn"
            onClick={onClose}
            aria-label="返回对话界面"
          >
            <ArrowLeft size={15} aria-hidden="true" />
            <span>返回对话</span>
          </button>
        </header>

        <div className="arona-starter-grid arona-daily-grid" role="list" aria-label="日常快捷任务">
          {cards.map((card) => (
            <article key={card.num} className="ba-card arona-starter-card" role="listitem">
              <span className="ba-card__number" aria-hidden="true">
                {card.num}
              </span>
              <div className="ba-card__content">
                <span className="ba-tag">{card.tag}</span>
                <h3>{card.title}</h3>
                <p>{card.desc}</p>
              </div>
              <button
                type="button"
                className="ba-button ba-button--card"
                disabled={sending}
                onClick={() => onStartTask(card.prompt)}
              >
                开始
              </button>
            </article>
          ))}
        </div>

        <footer className="arona-daily-foot">
          <CalendarCheck2 size={15} aria-hidden="true" />
          <span>所有快捷任务均作为普通对话消息发送，可在发送后随时分支（Fork）、侧聊（BTW）或编辑重发。</span>
        </footer>
      </div>
    </div>
  );
}
