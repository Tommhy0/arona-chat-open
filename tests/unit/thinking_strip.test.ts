import test from "node:test";
import assert from "node:assert/strict";
import { stripThinkingContent, ThinkingStreamFilter } from "../../shared/src/thinking.ts";
import { normalizeMessageMarkdown } from "../../frontend/src/utils/normalizeMarkdown.ts";

function streamByChunks(input: string, chunks: string[]): string {
  assert.equal(chunks.join(""), input);
  const filter = new ThinkingStreamFilter();
  let out = "";
  for (const chunk of chunks) {
    out += filter.push(chunk);
  }
  out += filter.flush();
  return filter.wasTruncatedInThinking() ? out.trimEnd() : out;
}

function streamCharByChar(input: string): string {
  return streamByChunks(input, Array.from(input));
}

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
    stripThinkingContent("<|begin_of_thought|>hidden<|end_of_thought|>\n完成"),
    "完成",
  );
  assert.equal(
    stripThinkingContent("<inner_thought>hidden</inner_thought>Visible"),
    "Visible",
  );
});

test("stripThinkingContent hides unclosed streaming blocks and orphan closing tags", () => {
  assert.equal(stripThinkingContent("<think>模型仍在思考，尚未闭合"), "");
  assert.equal(stripThinkingContent("前面的内容\n<think>中途开启的未闭合思考"), "前面的内容");
  assert.equal(
    stripThinkingContent("没有开标签的思考草稿\n</think>\n\n真正的回复正文！"),
    "真正的回复正文！",
  );
});

test("stripThinkingContent preserves literal <think> tags in inline code, tilde fences, backtick fences, and HTML entities", () => {
  const inlineSingle = "在 Markdown 中可以这样写 `<think>正文</think>` 作为示例。";
  assert.equal(stripThinkingContent(inlineSingle), inlineSingle);
  assert.equal(streamCharByChar(inlineSingle), inlineSingle);

  const inlineAtStart = "`<think>正文</think>` 位于开头也不会被误删。";
  assert.equal(stripThinkingContent(inlineAtStart), inlineAtStart);
  assert.equal(streamCharByChar(inlineAtStart), inlineAtStart);

  const inlineDouble = "含反引号示例：``<think>正文 `inner`</think>`` 保持完整。";
  assert.equal(stripThinkingContent(inlineDouble), inlineDouble);
  assert.equal(streamCharByChar(inlineDouble), inlineDouble);

  const inlineTripleOneLine = "单行三反引号 ```<think>正文</think>``` 也保持完整。";
  assert.equal(stripThinkingContent(inlineTripleOneLine), inlineTripleOneLine);
  assert.equal(streamCharByChar(inlineTripleOneLine), inlineTripleOneLine);

  const tildeFence = [
    "下面是波浪线围栏：",
    "~~~xml",
    "<think>正文</think>",
    "~~~",
    "结束。",
  ].join("\n");
  assert.equal(stripThinkingContent(tildeFence), tildeFence);
  assert.equal(streamCharByChar(tildeFence), tildeFence);

  const nestedTildeFence = [
    "~~~~markdown",
    "~~~",
    "<think>嵌套波浪线围栏正文</think>",
    "~~~",
    "~~~~",
  ].join("\n");
  assert.equal(stripThinkingContent(nestedTildeFence), nestedTildeFence);
  assert.equal(streamCharByChar(nestedTildeFence), nestedTildeFence);

  const backtickFence = [
    "示例 XML 如下：",
    "```xml",
    "<think>这是代码示例，不应被删除</think>",
    "```",
  ].join("\n");
  assert.equal(stripThinkingContent(backtickFence), backtickFence);
  assert.equal(streamCharByChar(backtickFence), backtickFence);

  const htmlEscaped = "转义写法：&lt;think&gt;正文&lt;/think&gt; 原样保留。";
  assert.equal(stripThinkingContent(htmlEscaped), htmlEscaped);
  assert.equal(streamCharByChar(htmlEscaped), htmlEscaped);
});

test("real thinking is still stripped when combined with literal <think> in inline code and ~~~ / ``` fences", () => {
  const combined = [
    "<think>内部机密思考，绝对不能泄露</think>",
    "",
    "请参考行内写法 `<think>正文</think>`，以及围栏示例：",
    "~~~xml",
    "<think>围栏正文</think>",
    "~~~",
    "还有反引号围栏：",
    "```xml",
    "<think>反引号围栏正文</think>",
    "```",
    "<reasoning>第二段隐藏思考不能泄露</reasoning>全部完成。",
  ].join("\n");

  const expected = [
    "请参考行内写法 `<think>正文</think>`，以及围栏示例：",
    "~~~xml",
    "<think>围栏正文</think>",
    "~~~",
    "还有反引号围栏：",
    "```xml",
    "<think>反引号围栏正文</think>",
    "```",
    "全部完成。",
  ].join("\n");

  assert.equal(stripThinkingContent(combined), expected);
  assert.equal(streamCharByChar(combined), expected);
  // Idempotent across repeated calls (e.g. stream filter -> save -> render -> copy)
  assert.equal(stripThinkingContent(expected), expected);
  assert.doesNotMatch(expected, /机密思考|第二段隐藏思考/);
});

test("stray unclosed backticks or escaped backticks cannot disable real thinking suppression", () => {
  const straySameLine = "这是一个未闭合反引号 ` 之后 <think>真实思考绝不泄露</think>最终答案。";
  assert.equal(stripThinkingContent(straySameLine), "这是一个未闭合反引号 ` 之后 最终答案。");
  assert.equal(streamCharByChar(straySameLine), "这是一个未闭合反引号 ` 之后 最终答案。");

  const strayAcrossParagraph = "第一段有未闭合 ` 反引号\n\n<think>跨段落思考绝不泄露</think>第二段正文。";
  assert.equal(stripThinkingContent(strayAcrossParagraph), "第一段有未闭合 ` 反引号\n\n第二段正文。");
  assert.equal(streamCharByChar(strayAcrossParagraph), "第一段有未闭合 ` 反引号\n\n第二段正文。");

  const escapedTick = "转义反引号 \\`<think>真实思考绝不泄露</think>正文\\`";
  assert.equal(stripThinkingContent(escapedTick), "转义反引号 \\`正文\\`");
  assert.equal(streamCharByChar(escapedTick), "转义反引号 \\`正文\\`");
});

test("ThinkingStreamFilter strips chunk-split open-source <think> blocks without flashing tags while preserving split inline/~~~ code", () => {
  const input =
    "<think>隐藏的 DeepSeek 思考内容</think>\n\n老师，写法是 `<think>正文</think>` 和：\n~~~md\n<think>围栏正文</think>\n~~~\n完毕！";
  const chunks = [
    "<th",
    "ink>隐藏",
    "的 DeepSeek 思考",
    "内容</th",
    "ink>\n\n老师，写法是 `",
    "<th",
    "ink>正文</th",
    "ink>` 和：\n~~",
    "~md\n<th",
    "ink>围栏正文</th",
    "ink>\n~~",
    "~\n完毕！",
  ];
  const result = streamByChunks(input, chunks);
  assert.equal(result, "老师，写法是 `<think>正文</think>` 和：\n~~~md\n<think>围栏正文</think>\n~~~\n完毕！");
  assert.doesNotMatch(result, /隐藏的 DeepSeek 思考内容/);
});

test("orphan closing </think> before literal inline code still drops prefill thought and keeps literal code", () => {
  const input = "无开标签的思考草稿\n</think>\n\n请用 `<think>正文</think>` 表示标签。";
  assert.equal(stripThinkingContent(input), "请用 `<think>正文</think>` 表示标签。");
});

test("code fences and backticks inside real <think> blocks are still stripped cleanly without leaking", () => {
  const input = [
    "<think>",
    "内部推理里包含 `行内代码` 与代码块：",
    "```ts",
    "const secret = 123;",
    "```",
    "~~~",
    "secret tilde",
    "~~~",
    "</think>",
    "",
    "最终答复：`const ok = true;` 与 `<think>字面说明</think>`。",
  ].join("\n");
  const expected = "最终答复：`const ok = true;` 与 `<think>字面说明</think>`。";
  assert.equal(stripThinkingContent(input), expected);
  assert.equal(streamCharByChar(input), expected);
  assert.doesNotMatch(expected, /内部推理|secret/);
});

test("frontend render and copy pipeline preserves literal inline/~~~ <think> while hiding real thought", () => {
  const raw = [
    "<think>真实内部思考，前端渲染和复制都绝不能出现</think>",
    "",
    "行内示例：`<think>正文</think>`，以及波浪线围栏：",
    "~~~xml",
    "<think>围栏正文</think>",
    "~~~",
  ].join("\n");

  const copied = stripThinkingContent(raw);
  const rendered = normalizeMessageMarkdown(copied);

  assert.doesNotMatch(copied, /真实内部思考/);
  assert.doesNotMatch(rendered, /真实内部思考/);
  assert.match(copied, /`<think>正文<\/think>`/);
  assert.match(copied, /~~~xml\n<think>围栏正文<\/think>\n~~~/);
  assert.match(rendered, /`<think>正文<\/think>`/);
  assert.match(rendered, /~~~xml\n<think>围栏正文<\/think>\n~~~/);
});


