import test from "node:test";
import assert from "node:assert/strict";
import { ThinkingStreamFilter, stripThinkingContent, thinkingPrefixModeForEndpoint } from "../../shared/src/thinking.ts";
const BT = String.fromCharCode(96);
const b3 = BT.repeat(3), b4 = BT.repeat(4);
const hidden = "SYNTHETIC_HIDDEN_SENTINEL";
const longAttr = 'x'.repeat(300);
const fixtures: Array<[string, string, string]> = [
  ["backtick XML fence", "示例：\n"+b3+"xml\n<think>XML</think>\n"+b3+"\n结束", "示例：\n"+b3+"xml\n<think>XML</think>\n"+b3+"\n结束"],
  ["nested backtick fence", b4+"markdown\n"+b3+"\n<think>XML</think>\n"+b3+"\n"+b4, b4+"markdown\n"+b3+"\n<think>XML</think>\n"+b3+"\n"+b4],
  ["tilde fence", "示例\n~~~xml\n<reasoning>XML</reasoning>\n~~~\n结束", "示例\n~~~xml\n<reasoning>XML</reasoning>\n~~~\n结束"],
  ["inline code double", "示例 "+BT.repeat(2)+"<think>XML</think>"+BT.repeat(2)+"。", "示例 "+BT.repeat(2)+"<think>XML</think>"+BT.repeat(2)+"。"],
  ["ordinary math", "若 0<x<1 且 x>0，$a<b$、$c>d$，则 x≤1。", "若 0<x<1 且 x>0，$a<b$、$c>d$，则 x≤1。"],
  ["lookalike tags", "普通 <thinking-like>标签</thinking-like> 与 <th>表头</th>。", "普通 <thinking-like>标签</thinking-like> 与 <th>表头</th>。"],
  ["case insensitive", "<ThInK>"+hidden+"</THINK>答案", "答案"],
  ["long attribute", '<think attr="'+longAttr+'">'+hidden+"</think>答案", "答案"],
  ["quoted greater-than", '<reasoning attr="a > b '+longAttr+'">'+hidden+"</reasoning>答案", "答案"],
  ["single quoted attribute", "<reflection attr='a > b "+longAttr+"'>"+hidden+"</reflection>答案", "答案"],
  ["long closing whitespace", "<think>"+hidden+"</think"+" ".repeat(90)+">答案", "答案"],
  ["orphan", hidden+"</think>答案", "答案"],
  ["orphan after literal code", hidden+" "+BT+"code"+BT+"\n</think>答案", "答案"],
  ["orphan after math", hidden+" 0<x<1\n</thinking>答案", "答案"],
  ["orphan long closing", hidden+"</think"+" ".repeat(80)+">答案", "答案"],
  ["multiple explicit blocks", "<think>"+hidden+"</think>答案<reasoning>"+hidden+"</reasoning>结束", "答案结束"],
  ["QwQ", "<｜thought｜>"+hidden+"<｜/thought｜>答案", "答案"],
  ["Qwen special", "<|begin_of_thought|>"+hidden+"<|end_of_thought|>答案", "答案"],
  ["full-width begin/end", "<｜begin▁of▁thought｜>"+hidden+"<｜end▁of▁thought｜>答案", "答案"],
  ["pipe tag", "<|thought|>"+hidden+"</|thought|>答案", "答案"],
  ["unclosed", "<think>"+hidden, ""],
  ["unclosed after prose", "答案\n<think>"+hidden, "答案"],
  ["incomplete recognized tag", "答案<think attr=\""+longAttr, "答案"],
  ["structured escaped", "正常 &lt;think&gt;说明&lt;/think&gt; 与反斜杠\\"+BT+"。","正常 &lt;think&gt;说明&lt;/think&gt; 与反斜杠\\"+BT+"。"],
  ["mixed math and tagged", "$x<y$，<think>"+hidden+"</think>最终。", "$x<y$，最终。"],
  ["literal after thought", "<think>"+hidden+"</think>\n"+b3+"xml\n<think>示例</think>\n"+b3, b3+"xml\n<think>示例</think>\n"+b3],
];
let partitions = 0;
function checkChunks(label: string, parts: string[], expected: string) {
  const f = new ThinkingStreamFilter();
  let out = "";
  for (const p of parts) {
    const delta = f.push(p);
    assert.doesNotMatch(delta, /SYNTHETIC_HIDDEN_SENTINEL/, label+" leaked before flush");
    out += delta;
  }
  out += f.flush();
  if (f.wasTruncatedInThinking()) out = out.trimEnd();
  assert.equal(out, expected, label+" chunks "+JSON.stringify(parts.map(p=>p.length)));
  partitions++;
}
for (const [label,input,expected] of fixtures) {
  test("arbitrary chunking: "+label, () => {
    assert.equal(stripThinkingContent(input), expected);
    checkChunks(label,[input],expected);
    checkChunks(label,Array.from(input),expected);
    for(let i=1;i<input.length;i++) checkChunks(label,[input.slice(0,i),input.slice(i)],expected);
    let rng=0x12345678;
    for(let k=0;k<40;k++){
      const parts:string[]=[];let i=0;
      while(i<input.length){rng=(Math.imul(rng,1664525)+1013904223)>>>0;const n=1+(rng%9);parts.push(input.slice(i,i+n));i+=n;}
      checkChunks(label,parts,expected);
    }
  });
}
test("explicit protocol mode: trusted tagged content streams; prefilled suppresses until closing tag", () => {
  const tagged = new ThinkingStreamFilter("tagged");
  assert.equal(tagged.push("普通正文"), "普通正文");
  assert.equal(tagged.push("<think attr=\""+longAttr), "");
  assert.equal(tagged.push("\">"+hidden+"</think>正文"), "正文");
  const prefill = new ThinkingStreamFilter("prefilled");
  assert.equal(prefill.push(hidden+"\n"+b3+"xml\n"), "");
  assert.equal(prefill.push("</th"), "");
  assert.equal(prefill.push("ink>正文"), "正文");
  const auto = new ThinkingStreamFilter();
  assert.equal(auto.push(hidden), "");
  assert.equal(auto.push("</think>答案"), "答案");
  assert.equal(auto.flush(), "");
  const unmarked = new ThinkingStreamFilter();
  assert.equal(unmarked.push("未知协议普通正文"), "");
  assert.equal(unmarked.flush(), "未知协议普通正文");
});
test("oversized recognized marker fails closed rather than exposing partial thought", () => {
  const f = new ThinkingStreamFilter();
  assert.equal(f.push("<think a=\""+ "x".repeat(17000)), "");
  assert.equal(f.push("\">"+hidden+"</think>ABC"), "");
  assert.equal(f.flush(),"");
  assert.equal(f.wasTruncatedInThinking(),true);
  assert.equal(stripThinkingContent("<think a=\""+"x".repeat(17000)+"\">"+hidden+"</think>ABC"), "");
  const orphan = new ThinkingStreamFilter();
  assert.equal(orphan.push(hidden), "");
  assert.equal(orphan.push("</think" + " ".repeat(17000)), "");
  assert.equal(orphan.push(">ANSWER"), "");
  assert.equal(orphan.flush(), "");
  assert.equal(stripThinkingContent(hidden + "</think" + " ".repeat(17000) + ">ANSWER"), "");
});
test("native structured endpoint policy is narrow; custom proxies remain conservative", () => {
  assert.equal(thinkingPrefixModeForEndpoint("https://api.openai.com/v1", "openai-chat"), "tagged");
  assert.equal(thinkingPrefixModeForEndpoint("https://api.openai.com/v1/responses", "openai-responses"), "tagged");
  assert.equal(thinkingPrefixModeForEndpoint("https://api.anthropic.com/v1/messages", "anthropic"), "tagged");
  assert.equal(thinkingPrefixModeForEndpoint("https://generativelanguage.googleapis.com/v1beta", "gemini"), "tagged");
  assert.equal(thinkingPrefixModeForEndpoint("https://api.openai.com.attacker.example/v1", "openai-chat"), "auto");
  assert.equal(thinkingPrefixModeForEndpoint("https://openrouter.ai/api/v1", "openai-chat"), "auto");
  assert.equal(thinkingPrefixModeForEndpoint("http://127.0.0.1:11434/v1", "openai-chat"), "auto");
  assert.equal(thinkingPrefixModeForEndpoint("https://api.anthropic.com:8443", "anthropic"), "auto");
  assert.equal(thinkingPrefixModeForEndpoint("http://api.openai.com/v1", "openai-chat"), "auto");
  assert.equal(thinkingPrefixModeForEndpoint("https://api.openai.com/v1", "gemini"), "auto");
});
test("report number of tested partitions", () => {
  console.log("chunk partitions exercised:", partitions);
  assert.ok(partitions > 2000);
});
