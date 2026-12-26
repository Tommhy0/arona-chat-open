import test from "node:test";
import assert from "node:assert/strict";
import { stripThinkingContent, ThinkingStreamFilter } from "../../shared/src/thinking.ts";

test("stripThinkingContent removes open-source and custom thinking tags cleanly", () => {
  assert.equal(
    stripThinkingContent("<think>DeepSeek R1 internal chain of thought\nline 2</think>\n\n你好，老师！"),
    "你好，老师！",
  );
  assert.equal(
    stripThinkingContent("<thinking>Claude style</thinking>\n\n最终回复。"),
    "最终回复。",
  );
  assert.equal(
    stripThinkingContent("<thought>Gemini style</thought>答案是 42。"),
    "答案是 42。",
  );
  assert.equal(
    stripThinkingContent("<reasoning>step 1</reasoning>第一段<reflection>check</reflection>第二段"),
    "第一段第二段",
  );
  assert.equal(
    stripThinkingContent("<｜thought｜>QwQ/Qwen full-width token<｜/thought｜>\n已完成。"),
    "已完成。",
  );
  assert.equal(
    stripThinkingContent("<|thought|>special pipe tag</|thought|>OK"),
    "OK",
  );
  assert.equal(
    stripThinkingContent("<inner_thought>hidden</inner_thought>Visible"),
    "Visible",
  );
});

test("stripThinkingContent hides unclosed streaming blocks and orphan closing tags", () => {
  assert.equal(
    stripThinkingContent("<think>模型仍在思考，尚未闭合"),
    "",
  );
  assert.equal(
    stripThinkingContent("前面的内容\n<think>中途开启的未闭合思考"),
    "前面的内容",
  );
  assert.equal(
    stripThinkingContent("没有开标签的思考草稿\n</think>\n\n真正的回复正文！"),
    "真正的回复正文！",
  );
});

test("stripThinkingContent preserves <think> tags inside fenced Markdown code blocks", () => {
  const input = [
    "<think>先隐藏真正的思考</think>",
    "",
    "示例 XML 如下：",
    "```xml",
    "<think>这是代码示例，不应被删除</think>",
    "```",
  ].join("\n");
  const expected = [
    "示例 XML 如下：",
    "```xml",
    "<think>这是代码示例，不应被删除</think>",
    "```",
  ].join("\n");
  assert.equal(stripThinkingContent(input), expected);
});

test("ThinkingStreamFilter strips chunk-split open-source <think> blocks without flashing tags", () => {
  const filter = new ThinkingStreamFilter();
  const chunks = [
    "<th",
    "ink>隐藏",
    "的 DeepSeek 思考",
    "内容</th",
    "ink>\n\n老师，",
    "这是最终",
    "答案！",
  ];
  const emitted: string[] = [];
  for (const chunk of chunks) {
    const out = filter.push(chunk);
    if (out) emitted.push(out);
  }
  const tail = filter.flush();
  if (tail) emitted.push(tail);

  const combined = emitted.join("");
  assert.equal(combined, "老师，这是最终答案！");
  assert.doesNotMatch(combined, /think|隐藏|思考/);
});

test("ThinkingStreamFilter handles multiple blocks and fenced code blocks across chunks", () => {
  const filter = new ThinkingStreamFilter();
  const chunks = [
    "<thought>a</thought>",
    "第一句。",
    "```html\n<think>",
    "code</think>\n```",
    "<reasoning>secret",
    "</reasoning>结尾。",
  ];
  let out = "";
  for (const chunk of chunks) {
    out += filter.push(chunk);
  }
  out += filter.flush();

  assert.equal(out, "第一句。```html\n<think>code</think>\n```结尾。");
});
