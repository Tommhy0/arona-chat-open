/**
 * Universal thinking/reasoning sanitizer for BOTH closed-source and open-source models
 * (DeepSeek R1, QwQ, Qwen3, Ollama/vLLM/LM Studio templates, Anthropic, Gemini, etc.).
 *
 * Strictly hides all internal thinking blocks while preserving normal prose and
 * fenced Markdown code blocks (```...```).
 */

const OPEN_TAG_RE =
  /<(?:think|thinking|thought|reasoning|reflection|inner_thought|\|thought\||｜thought｜|\|begin_of_thought\||｜begin▁of▁thought｜)(?:\s[^>]*)?>/i;
const CLOSE_TAG_RE =
  /<(?:\/(?:think|thinking|thought|reasoning|reflection|inner_thought|\|thought\||｜thought｜)|\|\/thought\||｜\/thought｜|\|end_of_thought\||｜end▁of▁thought｜)\s*>/i;
const MAX_TAG_HOLD_LEN = 36;

/**
 * Stateful streaming filter that suppresses thinking/reasoning tag blocks across arbitrary chunk
 * boundaries so users NEVER see `<think>` or internal chain-of-thought flash on screen,
 * while leaving `<think>` examples inside fenced Markdown code blocks intact.
 */
export class ThinkingStreamFilter {
  private buffer = "";
  private inThinking = false;
  private inCodeFence = false;
  private emittedAnyVisible = false;
  private endedInThinking = false;

  push(chunk: string): string {
    if (!chunk) return "";
    this.buffer += chunk;
    return this.drain(false);
  }

  flush(): string {
    return this.drain(true);
  }

  wasTruncatedInThinking(): boolean {
    return this.endedInThinking;
  }

  private drain(isFinal: boolean): string {
    let out = "";

    while (this.buffer.length > 0) {
      if (this.inThinking) {
        const closeMatch = CLOSE_TAG_RE.exec(this.buffer);
        if (closeMatch) {
          this.buffer = this.buffer.slice(closeMatch.index + closeMatch[0].length);
          this.inThinking = false;
          continue;
        }
        // Discard inner thinking content while keeping a short tail in case closing tag is split across chunks
        if (!isFinal && this.buffer.length > MAX_TAG_HOLD_LEN) {
          this.buffer = this.buffer.slice(this.buffer.length - MAX_TAG_HOLD_LEN);
        } else if (isFinal) {
          this.buffer = "";
          this.endedInThinking = true;
        }
        break;
      }

      // Check for fenced code block toggles so we do not strip code examples of XML tags
      const fenceIdx = this.buffer.indexOf("```");
      if (this.inCodeFence) {
        if (fenceIdx >= 0) {
          out += this.buffer.slice(0, fenceIdx + 3);
          this.buffer = this.buffer.slice(fenceIdx + 3);
          this.inCodeFence = false;
          this.emittedAnyVisible = true;
          continue;
        }
        const safeLen = isFinal ? this.buffer.length : Math.max(0, this.buffer.length - 3);
        if (safeLen > 0) {
          out += this.buffer.slice(0, safeLen);
          this.buffer = this.buffer.slice(safeLen);
          this.emittedAnyVisible = true;
        }
        break;
      }

      const openMatch = OPEN_TAG_RE.exec(this.buffer);
      const closeMatch = !this.emittedAnyVisible ? CLOSE_TAG_RE.exec(this.buffer) : null;

      // Determine earliest special marker (opening tag, orphan closing tag, or code fence)
      let nextKind: "open" | "orphan-close" | "fence" | null = null;
      let nextIdx = Infinity;

      if (openMatch && openMatch.index < nextIdx) {
        nextIdx = openMatch.index;
        nextKind = "open";
      }
      if (closeMatch && closeMatch.index < nextIdx) {
        nextIdx = closeMatch.index;
        nextKind = "orphan-close";
      }
      if (fenceIdx >= 0 && fenceIdx < nextIdx) {
        nextIdx = fenceIdx;
        nextKind = "fence";
      }

      if (nextKind === "open" && openMatch) {
        const before = this.buffer.slice(0, openMatch.index);
        if (before) {
          const piece = this.emittedAnyVisible ? before : before.replace(/^\s+/, "");
          if (piece) {
            out += piece;
            this.emittedAnyVisible = true;
          }
        }
        this.buffer = this.buffer.slice(openMatch.index + openMatch[0].length);
        this.inThinking = true;
        continue;
      }

      if (nextKind === "orphan-close" && closeMatch) {
        // Everything before an orphan closing </think> was leaked prompt-prefilled reasoning
        this.buffer = this.buffer.slice(closeMatch.index + closeMatch[0].length);
        continue;
      }

      if (nextKind === "fence") {
        const before = this.buffer.slice(0, fenceIdx + 3);
        const piece = this.emittedAnyVisible ? before : before.replace(/^\s+/, "");
        out += piece;
        this.buffer = this.buffer.slice(fenceIdx + 3);
        this.inCodeFence = true;
        this.emittedAnyVisible = true;
        continue;
      }

      // No full tag found yet: hold back potential partial `<...` or `` ` `` prefix at tail
      if (!isFinal) {
        const lastLt = this.buffer.lastIndexOf("<");
        const lastTick = this.buffer.lastIndexOf("`");
        let holdFrom = this.buffer.length;
        if (lastLt >= 0 && this.buffer.length - lastLt < MAX_TAG_HOLD_LEN) {
          holdFrom = Math.min(holdFrom, lastLt);
        }
        if (lastTick >= 0 && this.buffer.length - lastTick < 3) {
          holdFrom = Math.min(holdFrom, lastTick);
        }
        if (holdFrom > 0) {
          const rawPiece = this.buffer.slice(0, holdFrom);
          const piece = this.emittedAnyVisible ? rawPiece : rawPiece.replace(/^\s+/, "");
          if (piece) {
            out += piece;
            this.emittedAnyVisible = true;
          }
          this.buffer = this.buffer.slice(holdFrom);
        }
        break;
      }

      const piece = this.emittedAnyVisible ? this.buffer : this.buffer.replace(/^\s+/, "");
      if (piece) {
        out += piece;
        this.emittedAnyVisible = true;
      }
      this.buffer = "";
      break;
    }

    return out;
  }
}

/**
 * Strips all inline thinking/reasoning blocks from a complete or partial assistant reply.
 * Handles paired tags, unclosed streaming tags, and orphan closing tags from open-source
 * chat templates (DeepSeek R1, QwQ, Qwen3, Ollama/vLLM/LM Studio) while keeping
 * `<think>` examples inside fenced Markdown code blocks untouched.
 */
export function stripThinkingContent(raw: string): string {
  if (!raw) return "";
  const filter = new ThinkingStreamFilter();
  const out = filter.push(raw) + filter.flush();
  return filter.wasTruncatedInThinking() ? out.trimEnd() : out;
}
