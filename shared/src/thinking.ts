/**
 * Universal thinking/reasoning sanitizer for BOTH closed-source and open-source models
 * (DeepSeek R1, QwQ, Qwen3, Ollama/vLLM/LM Studio templates, Anthropic, Gemini, etc.).
 *
 * Strictly hides all internal thinking blocks while preserving normal prose,
 * inline code spans (`...`, ``...``), and fenced Markdown code blocks (``` and ~~~).
 */

// Match only supported structural markers, never arbitrary '<' in math or prose.
// Keep a recognized partial marker until the delimiter is known; no fixed 36-character tail.
const OPEN_TAGS = ["think", "thinking", "thought", "reasoning", "reflection", "inner_thought", "|thought|", "｜thought｜", "|begin_of_thought|", "｜begin▁of▁thought｜"];
const CLOSE_TAGS = ["/think", "/thinking", "/thought", "/reasoning", "/reflection", "/inner_thought", "/|thought|", "/｜thought｜", "|/thought|", "｜/thought｜", "|end_of_thought|", "｜end▁of▁thought｜"];
const MAX_MARKER_LENGTH = 16384;
type CompleteTagCandidate = { index: number; length: number; kind: "open" | "close"; partial: false };
type PartialTagCandidate = { index: number; kind: "open" | "close"; partial: true; recognized: boolean };
type TagCandidate = CompleteTagCandidate | PartialTagCandidate;

function isCompleteTag(candidate: TagCandidate | null): candidate is CompleteTagCandidate {
  return candidate !== null && !candidate.partial;
}

function findTagCandidate(str: string, kind: "open" | "close"): TagCandidate | null {
  const names = kind === "open" ? OPEN_TAGS : CLOSE_TAGS;
  for (let index = str.indexOf("<"); index >= 0; index = str.indexOf("<", index + 1)) {
    const suffix = str.slice(index + 1);
    const lower = suffix.toLowerCase();
    for (const name of names) {
      if (suffix.length < name.length && name.startsWith(lower)) {
        return { index, kind, partial: true, recognized: false };
      }
      if (!lower.startsWith(name)) continue;
      let pos = index + 1 + name.length;
      if (pos === str.length) return { index, kind, partial: true, recognized: true };
      if (str[pos] === ">") return { index, length: pos + 1 - index, kind, partial: false };
      if (!/\s/u.test(str[pos])) continue;
      // Long opening attributes, including quoted '>' characters; closing tags allow whitespace only.
      let quote = "";
      for (; pos < str.length; pos += 1) {
        const ch = str[pos];
        if (quote) {
          if (ch === quote) quote = "";
          continue;
        }
        if (ch === ">") return { index, length: pos + 1 - index, kind, partial: false };
        if (kind === "close" && !/\s/u.test(ch)) break;
        if (kind === "open" && (ch === '"' || ch === "'")) quote = ch;
      }
      if (pos === str.length) return { index, kind, partial: true, recognized: true };
    }
  }
  return null;
}

/**
 * Unknown providers may start with a prompt-prefilled thought and send only its closing tag.
 * Default conservative mode withholds the ambiguous prefix until a structural boundary or EOF.
 * Use "tagged" only when the caller explicitly knows unmarked prefixes are public.
 * Use "prefilled" only when the upstream explicitly declares it starts inside a thought.
 */
export type ThinkingPrefixMode = "auto" | "tagged" | "prefilled";

/** Only select streaming for exact HTTPS native hosts with a structured public text channel.
 * Custom gateways (even ones declaring a native-shaped protocol) stay conservative.
 * Prefilled mode requires an explicit upstream contract, not a model-name heuristic.
 */
export function thinkingPrefixModeForEndpoint(endpoint: string, protocol: string): ThinkingPrefixMode {
  try {
    const url = new URL(endpoint);
    if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) return "auto";
    const host = url.hostname.toLowerCase();
    if (host === "api.openai.com" && (protocol === "openai-chat" || protocol === "openai-responses")) return "tagged";
    if (host === "api.anthropic.com" && protocol === "anthropic") return "tagged";
    if (host === "generativelanguage.googleapis.com" && protocol === "gemini") return "tagged";
  } catch {
    // Unknown/non-URL endpoint: default conservative.
  }
  return "auto";
}
const MAX_INLINE_CODE_HOLD_LEN = 4096;

type FenceState = {
  char: "`" | "~";
  length: number;
};

function isEscaped(str: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && str[i] === "\\"; i -= 1) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function countRun(str: string, start: number, ch: string): number {
  let end = start;
  while (end < str.length && str[end] === ch) {
    end += 1;
  }
  return end - start;
}

function findNextUnescapedBacktick(str: string, from = 0): number {
  for (let i = from; i < str.length; i += 1) {
    if (str[i] === "`" && !isEscaped(str, i)) {
      return i;
    }
  }
  return -1;
}

function endsWithLineBreak(str: string): boolean {
  return str.endsWith("\n");
}

/**
 * Finds the earliest line-start position in `str` that begins with optional 0..3 spaces
 * followed by a fenced code marker (3+ backticks or 3+ tildes) OR, when `!isFinal`,
 * a potential partial fence marker at the very end of `str`.
 */
function findEarliestFenceCandidate(
  str: string,
  atLineStart: boolean,
  isFinal: boolean,
): { index: number; incomplete: boolean } | null {
  let pos = atLineStart ? 0 : str.indexOf("\n") + 1;
  if (!atLineStart && pos === 0) return null;

  while (pos <= str.length) {
    const lineEndIdx = str.indexOf("\n", pos);
    const hasNewline = lineEndIdx >= 0;
    const line = hasNewline ? str.slice(pos, lineEndIdx) : str.slice(pos);
    const cleanLine = line.endsWith("\r") ? line.slice(0, -1) : line;

    // Count 0..3 leading spaces
    let spaces = 0;
    while (spaces < cleanLine.length && spaces < 4 && cleanLine[spaces] === " ") {
      spaces += 1;
    }
    if (spaces <= 3) {
      const rest = cleanLine.slice(spaces);
      if (rest.length === 0) {
        // If at EOF and !isFinal, leading 0..3 spaces at a fresh line start might precede ~~~ or ```
        if (!hasNewline && !isFinal && spaces > 0) {
          return { index: pos, incomplete: true };
        }
      } else if (rest[0] === "`" || rest[0] === "~") {
        const ch = rest[0];
        const runLen = countRun(rest, 0, ch);
        if (runLen >= 3) {
          const info = rest.slice(runLen);
          if (!hasNewline && !isFinal) {
            return { index: pos, incomplete: true };
          }
          // CommonMark: backtick fence info string cannot contain backticks
          if (ch === "~" || !info.includes("`")) {
            return { index: pos, incomplete: false };
          }
        } else if (!hasNewline && !isFinal && runLen === rest.length) {
          // 1 or 2 fence chars right at EOF of a line start — could become 3+ in next chunk
          return { index: pos, incomplete: true };
        }
      }
    }

    if (!hasNewline) break;
    pos = lineEndIdx + 1;
  }
  return null;
}

function parseLineStartFenceOpen(
  str: string,
  isFinal: boolean,
): { status: "open"; fence: FenceState; consumeLen: number } | { status: "incomplete" } | { status: "none" } {
  const nlIdx = str.indexOf("\n");
  const hasNewline = nlIdx >= 0;
  const lineWithCr = hasNewline ? str.slice(0, nlIdx) : str;
  const line = lineWithCr.endsWith("\r") ? lineWithCr.slice(0, -1) : lineWithCr;

  let spaces = 0;
  while (spaces < line.length && spaces < 4 && line[spaces] === " ") {
    spaces += 1;
  }
  if (spaces > 3) return { status: "none" };

  const rest = line.slice(spaces);
  if (rest.length === 0) {
    return !hasNewline && !isFinal ? { status: "incomplete" } : { status: "none" };
  }

  const ch = rest[0];
  if (ch !== "`" && ch !== "~") return { status: "none" };

  const runLen = countRun(rest, 0, ch);
  if (runLen < 3) {
    if (!hasNewline && !isFinal && runLen === rest.length) {
      return { status: "incomplete" };
    }
    return { status: "none" };
  }

  if (!hasNewline && !isFinal) {
    return { status: "incomplete" };
  }

  const info = rest.slice(runLen);
  if (ch === "`" && info.includes("`")) {
    return { status: "none" };
  }

  return {
    status: "open",
    fence: { char: ch, length: runLen },
    consumeLen: hasNewline ? nlIdx + 1 : str.length,
  };
}

function parseLineStartFenceClose(
  str: string,
  fence: FenceState,
  isFinal: boolean,
): { status: "close"; consumeLen: number } | { status: "incomplete" } | { status: "none" } {
  const nlIdx = str.indexOf("\n");
  const hasNewline = nlIdx >= 0;
  const lineWithCr = hasNewline ? str.slice(0, nlIdx) : str;
  const line = lineWithCr.endsWith("\r") ? lineWithCr.slice(0, -1) : lineWithCr;

  let spaces = 0;
  while (spaces < line.length && spaces < 4 && line[spaces] === " ") {
    spaces += 1;
  }
  if (spaces > 3) return { status: "none" };

  const rest = line.slice(spaces);
  if (rest.length === 0) {
    return !hasNewline && !isFinal ? { status: "incomplete" } : { status: "none" };
  }

  if (rest[0] !== fence.char) return { status: "none" };

  const runLen = countRun(rest, 0, fence.char);
  const trailing = rest.slice(runLen);
  if (!/^[ \t]*$/.test(trailing)) return { status: "none" };

  if (runLen < fence.length) {
    if (!hasNewline && !isFinal && trailing.length === 0) {
      return { status: "incomplete" };
    }
    return { status: "none" };
  }

  if (!hasNewline && !isFinal) {
    return { status: "incomplete" };
  }

  return {
    status: "close",
    consumeLen: hasNewline ? nlIdx + 1 : str.length,
  };
}

/**
 * Stateful streaming filter that suppresses thinking/reasoning tag blocks across arbitrary chunk
 * boundaries so users NEVER see `<think>` or internal chain-of-thought flash on screen,
 * while keeping literal `<think>` examples inside Markdown inline code spans (`...`, ``...``)
 * and fenced code blocks (``` and ~~~) completely intact.
 */
export class ThinkingStreamFilter {
  private buffer = "";
  private inThinking = false;
  private prefixResolved: boolean;
  private pendingVisible = "";
  private discardRemainder = false;

  constructor(mode: ThinkingPrefixMode = "auto") {
    this.prefixResolved = mode === "tagged";
    this.inThinking = mode === "prefilled";
  }

  private release(out: string, final: boolean): string {
    if (!this.prefixResolved && !final) {
      this.pendingVisible += out;
      return "";
    }
    const visible = this.pendingVisible + out;
    this.pendingVisible = "";
    return visible;
  }
  private fence: FenceState | null = null;
  private inlineCodeTicks = 0;
  private atLineStart = true;
  private emittedAnyVisible = false;
  private endedInThinking = false;

  push(chunk: string): string {
    if (!chunk || this.discardRemainder) return "";
    this.buffer += chunk;
    return this.release(this.drain(false), false);
  }

  flush(): string {
    const out = this.drain(true);
    if (this.inThinking) this.endedInThinking = true;
    return this.release(out, true);
  }

  wasTruncatedInThinking(): boolean {
    return this.endedInThinking;
  }

  private emitVisible(raw: string): string {
    if (!raw) return "";
    if (!this.emittedAnyVisible) {
      const trimmed = raw.replace(/^\s+/, "");
      if (!trimmed) {
        return "";
      }
      this.emittedAnyVisible = true;
      this.atLineStart = endsWithLineBreak(trimmed);
      return trimmed;
    }
    this.atLineStart = endsWithLineBreak(raw);
    return raw;
  }

  private drain(isFinal: boolean): string {
    let out = "";

    while (this.buffer.length > 0) {
      // 1. Inside a real thinking block — discard until matching closing tag
      if (this.inThinking) {
        const close = findTagCandidate(this.buffer, "close");
        if (isCompleteTag(close) && close.length <= MAX_MARKER_LENGTH) {
          this.buffer = this.buffer.slice(close.index + close.length);
          this.inThinking = false;
          this.prefixResolved = true;
          continue;
        }
        if (isCompleteTag(close) && close.length > MAX_MARKER_LENGTH) {
          this.buffer = "";
          this.discardRemainder = true;
          this.endedInThinking = true;
        } else if (isFinal) {
          this.buffer = "";
          this.endedInThinking = true;
        } else {
          this.buffer = close ? this.buffer.slice(close.index) : "";
          if (this.buffer.length > MAX_MARKER_LENGTH) {
            this.buffer = "";
            this.discardRemainder = true;
            this.endedInThinking = true;
          }
        }
        break;
      }

      // 2. Inside a Markdown fenced code block (``` or ~~~) — pass everything verbatim until matching closing fence
      if (this.fence) {
        if (this.atLineStart) {
          const closeCheck = parseLineStartFenceClose(this.buffer, this.fence, isFinal);
          if (closeCheck.status === "incomplete") {
            break;
          }
          if (closeCheck.status === "close") {
            const consumed = this.buffer.slice(0, closeCheck.consumeLen);
            out += this.emitVisible(consumed);
            this.buffer = this.buffer.slice(closeCheck.consumeLen);
            this.fence = null;
            continue;
          }
        }

        const nlIdx = this.buffer.indexOf("\n");
        if (nlIdx >= 0) {
          const line = this.buffer.slice(0, nlIdx + 1);
          out += this.emitVisible(line);
          this.buffer = this.buffer.slice(nlIdx + 1);
          continue;
        }

        // No newline yet on current non-closing line
        if (!this.atLineStart || isFinal) {
          out += this.emitVisible(this.buffer);
          this.buffer = "";
          break;
        }

        // We already checked parseLineStartFenceClose above and it was "none", so this partial line cannot close the fence
        out += this.emitVisible(this.buffer);
        this.buffer = "";
        break;
      }

      // 3. Scanning a candidate CommonMark inline code span (buffer starts with `inlineCodeTicks` backticks)
      if (this.inlineCodeTicks > 0) {
        const n = this.inlineCodeTicks;
        let scan = n;
        let matchedEnd = -1;
        let waitingForMore = false;
        let hitBlankLine = false;

        while (scan < this.buffer.length) {
          if (this.buffer[scan] === "\n") {
            const nextChar = this.buffer[scan + 1];
            if (nextChar === "\n" || (nextChar === "\r" && this.buffer[scan + 2] === "\n")) {
              hitBlankLine = true;
              break;
            }
            if (!isFinal && (scan + 1 === this.buffer.length || (nextChar === "\r" && scan + 2 === this.buffer.length))) {
              // Could become a blank line in next chunk, keep scanning or wait at loop end
            }
            scan += 1;
            continue;
          }

          if (this.buffer[scan] === "`") {
            const runLen = countRun(this.buffer, scan, "`");
            const runEnd = scan + runLen;
            if (!isFinal && runEnd === this.buffer.length) {
              // Wait so we know the exact backtick count of the closing delimiter run
              waitingForMore = true;
              break;
            }
            if (runLen === n) {
              matchedEnd = runEnd;
              break;
            }
            scan = runEnd;
            continue;
          }

          scan += 1;
        }

        if (matchedEnd >= 0) {
          const span = this.buffer.slice(0, matchedEnd);
          out += this.emitVisible(span);
          this.buffer = this.buffer.slice(matchedEnd);
          this.inlineCodeTicks = 0;
          continue;
        }

        if (waitingForMore && this.buffer.length <= MAX_INLINE_CODE_HOLD_LEN) {
          break;
        }

        if (!isFinal && !hitBlankLine && this.buffer.length <= MAX_INLINE_CODE_HOLD_LEN) {
          break;
        }

        // Unclosed stray backtick run — emit ONLY the opening backticks literally,
        // then re-scan the remaining buffer as normal prose so real <think> is never bypassed.
        const literalTicks = this.buffer.slice(0, n);
        out += this.emitVisible(literalTicks);
        this.buffer = this.buffer.slice(n);
        this.inlineCodeTicks = 0;
        continue;
      }

      // 4. Normal prose: skip leading whitespace before first visible output so line-start fences/tags align cleanly
      if (!this.emittedAnyVisible) {
        const leadingWs = /^\s+/.exec(this.buffer);
        if (leadingWs) {
          if (leadingWs[0].includes("\n")) {
            this.atLineStart = true;
          }
          // Keep leading spaces only if they might be 0..3 leading spaces before a line-start fence
          const consumed = leadingWs[0];
          const lastNl = consumed.lastIndexOf("\n");
          if (lastNl >= 0) {
            this.buffer = this.buffer.slice(lastNl + 1);
            this.atLineStart = true;
            if (/^ +$/.test(this.buffer) && !isFinal && this.buffer.length <= 3) {
              break;
            }
            continue;
          }
          if (!isFinal && consumed.length <= 3 && this.buffer.length === consumed.length && /^ +$/.test(consumed)) {
            break;
          }
          // Preserve spaces before a fence on the same line, otherwise discard leading whitespace
          const afterWs = this.buffer.slice(consumed.length);
          if (afterWs.length === 0) {
            this.buffer = "";
            break;
          }
          if (!(this.atLineStart && consumed.length <= 3 && /^ +$/.test(consumed) && (afterWs[0] === "`" || afterWs[0] === "~"))) {
            this.buffer = afterWs;
            continue;
          }
        }
      }

      // 5. Find earliest special marker in normal prose
      const fenceCand = findEarliestFenceCandidate(this.buffer, this.atLineStart, isFinal);
      const backtickIdx = findNextUnescapedBacktick(this.buffer, 0);
      const openMatch = findTagCandidate(this.buffer, "open");
      const closeMatch = findTagCandidate(this.buffer, "close");

      type MarkerKind = "fence" | "inline-code" | "open-think" | "orphan-close";
      let nextKind: MarkerKind | null = null;
      let nextIdx = Infinity;

      if (fenceCand && fenceCand.index < nextIdx) {
        nextIdx = fenceCand.index;
        nextKind = "fence";
      }
      if (backtickIdx >= 0 && backtickIdx < nextIdx) {
        nextIdx = backtickIdx;
        nextKind = "inline-code";
      }
      if (openMatch && openMatch.index < nextIdx) {
        nextIdx = openMatch.index;
        nextKind = "open-think";
      }
      if (closeMatch && closeMatch.index < nextIdx) {
        nextIdx = closeMatch.index;
        nextKind = "orphan-close";
      }

      if (nextKind === "fence" && fenceCand) {
        if (nextIdx > 0) {
          out += this.emitVisible(this.buffer.slice(0, nextIdx));
          this.buffer = this.buffer.slice(nextIdx);
          // Re-evaluate from index 0 with updated atLineStart
          continue;
        }
        const openCheck = parseLineStartFenceOpen(this.buffer, isFinal);
        if (openCheck.status === "incomplete") {
          break;
        }
        if (openCheck.status === "open") {
          const openingLine = this.buffer.slice(0, openCheck.consumeLen);
          out += this.emitVisible(openingLine);
          this.buffer = this.buffer.slice(openCheck.consumeLen);
          this.fence = openCheck.fence;
          continue;
        }
        // Not actually a fence (e.g. ```<think>...</think>``` single-line inline code span!)
        // Fall through to inline code / prose handling at index 0
        const fallbackTick = findNextUnescapedBacktick(this.buffer, 0);
        if (fallbackTick >= 0) {
          if (fallbackTick > 0) {
            out += this.emitVisible(this.buffer.slice(0, fallbackTick));
            this.buffer = this.buffer.slice(fallbackTick);
            continue;
          }
          const runLen = countRun(this.buffer, 0, "`");
          if (!isFinal && runLen === this.buffer.length) {
            break;
          }
          this.inlineCodeTicks = runLen;
          continue;
        }
      }

      if (nextKind === "inline-code") {
        if (nextIdx > 0) {
          out += this.emitVisible(this.buffer.slice(0, nextIdx));
          this.buffer = this.buffer.slice(nextIdx);
          continue;
        }
        const runLen = countRun(this.buffer, 0, "`");
        if (!isFinal && runLen === this.buffer.length) {
          // Wait to know exact opening backtick count (1 vs 2 vs 3)
          break;
        }
        this.inlineCodeTicks = runLen;
        continue;
      }

      if ((nextKind === "open-think" && openMatch) || (nextKind === "orphan-close" && closeMatch)) {
        const marker = nextKind === "open-think" ? openMatch! : closeMatch!;
        if (!isCompleteTag(marker)) {
          if (marker.index > 0) {
            out += this.emitVisible(this.buffer.slice(0, marker.index));
            this.buffer = this.buffer.slice(marker.index);
          }
          if (this.buffer.length > MAX_MARKER_LENGTH || (isFinal && marker.recognized)) {
            // Fail closed for an oversized or unfinished recognized protocol marker.
            if (marker.kind === "close" && !this.prefixResolved) {
              this.pendingVisible = "";
              out = "";
            }
            this.buffer = "";
            this.discardRemainder = true;
            this.endedInThinking = true;
          } else if (isFinal) {
            out += this.emitVisible(this.buffer);
            this.buffer = "";
          }
          break;
        }
        if (marker.length > MAX_MARKER_LENGTH) {
          if (marker.kind === "close" && !this.prefixResolved) {
            this.pendingVisible = "";
            out = "";
          } else if (marker.index > 0) {
            out += this.emitVisible(this.buffer.slice(0, marker.index));
          }
          this.buffer = "";
          this.discardRemainder = true;
          this.endedInThinking = true;
          break;
        }
        if (marker.kind === "open") {
          if (marker.index > 0) out += this.emitVisible(this.buffer.slice(0, marker.index));
          this.buffer = this.buffer.slice(marker.index + marker.length);
          this.inThinking = true;
          continue;
        }
        // A closing marker without an opening marker can be a prefilled thought.
        // Before a confirmed boundary, discard ALL withheld prefix, even across prior pushes.
        if (!this.prefixResolved) {
          this.pendingVisible = "";
          out = "";
          this.emittedAnyVisible = false;
        } else if (marker.index > 0) {
          out += this.emitVisible(this.buffer.slice(0, marker.index));
        }
        this.buffer = this.buffer.slice(marker.index + marker.length);
        this.prefixResolved = true;
        this.atLineStart = true;
        continue;
      }

      // 6. No full marker found: hold back potential partial `<...` or `\` at tail when streaming
      if (!isFinal) {
        let holdFrom = this.buffer.length;
        // Hold trailing backslash(es) so `\` + `` ` `` isn't misclassified across chunks
        if (this.buffer.endsWith("\\")) {
          let bs = this.buffer.length - 1;
          while (bs > 0 && this.buffer[bs - 1] === "\\") bs -= 1;
          holdFrom = Math.min(holdFrom, bs);
        }
        if (holdFrom > 0) {
          out += this.emitVisible(this.buffer.slice(0, holdFrom));
          this.buffer = this.buffer.slice(holdFrom);
        }
        break;
      }

      out += this.emitVisible(this.buffer);
      this.buffer = "";
      break;
    }

    return out;
  }
}

/**
 * Strips all inline thinking/reasoning blocks from a complete or partial assistant reply.
 * Handles paired tags, unclosed streaming tags, and orphan closing tags from open-source
 * chat templates (DeepSeek R1, QwQ, Qwen3, Ollama/vLLM/LM Studio) while preserving
 * literal `<think>` tags inside Markdown inline code spans (`...`, ``...``) and
 * fenced code blocks (``` and ~~~).
 */
export function stripThinkingContent(raw: string): string {
  if (!raw) return "";
  const filter = new ThinkingStreamFilter();
  const out = filter.push(raw) + filter.flush();
  return filter.wasTruncatedInThinking() ? out.trimEnd() : out;
}
