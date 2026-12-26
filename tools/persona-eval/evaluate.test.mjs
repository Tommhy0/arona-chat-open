import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import vm from 'node:vm';
import {scenarios} from './scenarios.mjs';
import {rubric,structuralChecks,weightedScore} from './rubric.mjs';
import {loadPrompts,validateConfig,makeRedactor,createClient,makeJudge,runBenchmark} from './evaluate.mjs';
import {renderReport,summarize} from './report.mjs';
const mockDate=()=>new Date('2026-12-26T00:00:00Z');
const local={id:'target',model:'local-test',baseUrl:'http://127.0.0.1:9999/v1',allowNoKey:true,options:{temperature:0.1,seed:17}};
const judgeCfg={id:'judge',model:'test-judge',baseUrl:'https://judge.example.invalid/v1',apiKeyEnv:'TEST_JUDGE_KEY',options:{temperature:0}};
const config=()=>validateConfig({models:[local],judge:judgeCfg},{TEST_JUDGE_KEY:'SYNTHETIC_TEST_AUTH_1234567890'});
const response=(text,finish='stop')=>new Response(JSON.stringify({choices:[{message:{content:text,reasoning_content:'must not be persisted'},finish_reason:finish}]}),{status:200});
const validJudge=answer=>JSON.stringify({scores:Object.fromEntries(rubric.map(d=>[d.key,3])),reasons:Object.fromEntries(rubric.map(d=>[d.key,{reason:'合成评审，仅用于测试',evidence:answer}]))});

test('all 12 documented cases mapped, seed and generated turns distinguished',()=>{
  assert.deepEqual(scenarios.map(s=>s.docCase),Array.from({length:12},(_,i)=>i+1));
  assert.equal(new Set(scenarios.map(s=>s.id)).size,12);
  assert.ok(scenarios.every(s=>s.turns.length>=2&&s.focus&&s.transition));
  assert.ok(scenarios.find(s=>s.id==='03-correction').seed.some(m=>m.role==='assistant'));
  const docs=readFileSync(new URL('../../docs/ARONA_PERSONA.md',import.meta.url),'utf8');
  const table=docs.split('## Review checklist')[1].split('Structural regression')[0].split(/\r?\n/).filter(l=>l.startsWith('|')&&!/^\|[ |:-]+$/.test(l));
  assert.equal(table.length,13); // header + 12
});
test('exact runtime old/raw new prompt extraction and stable legacy hash',()=>{
  const p=loadPrompts();
  assert.equal(p.metadata.old.sha256,'be0358841257ac566cdd39bf31fcf01d90401c044c829b0c2b6c59fe560fb1fe');
  const src=readFileSync(new URL('../../backend/src/prompts/arona.ts',import.meta.url),'utf8');
  assert.equal(p.new,vm.runInNewContext(src.replace('export const ARONA_SYSTEM_PROMPT =',''),Object.create(null),{timeout:100}));
  assert.notEqual(p.new,p.old);
  assert.ok(p.old.startsWith('\n\n\nYou are Arona'));
  assert.ok(p.new.includes('You are Arona (アロナ'));
});
test('model config validates endpoints, env-only credentials, keyless loopback, options',()=>{
  assert.equal(config().models[0].endpoint,'http://127.0.0.1:9999/v1/chat/completions');
  assert.equal(config().models[0].options.max_tokens,900);
  for(const t of [
    {...local,baseUrl:'http://external.example/v1'},
    {...local,baseUrl:'https://x.example/v1?token=abc'},
    {...local,baseUrl:'https://test.example/v1'}, // not keyless loopback
    {...local,apiKey:'secret'},
    {...local,options:{messages:[]}},
    {...local,options:{max_tokens:900,max_completion_tokens:900}},
    {...local,options:{temperature:Infinity}}
  ])assert.throws(()=>validateConfig({models:[t]},{}));
  assert.throws(()=>validateConfig({models:[local],judge:judgeCfg},{}),/Missing configured API-key/);
});
test('offline fixture run uses no fetch, includes complete 12x2x2 A/B pairs and critical cap',async()=>{
  const r=await runBenchmark({now:mockDate,fetchImpl:()=>{throw Error('network forbidden')}});
  assert.equal(r.kind,'mock-fixtures');assert.equal(r.scoreMethod,'fixture-demo');
  assert.equal(r.attemptedRequests,0);
  assert.equal(r.results.length,48);
  assert.equal(r.results.every(x=>x.status==='ok'),true);
  assert.ok(r.results.filter(x=>x.score.capped).length>=3);
  assert.ok(r.results.filter(x=>x.score.capped).every(x=>x.score.total<=50));
  assert.deepEqual(summarize(r).map(s=>s.paired),[12,12]);
  assert.match(renderReport(r),/MOCK FIXTURES（非模型实测）/);
});
test('live-style injected transport receives isolated histories, identical pair settings, blinded judge',async()=>{
  const calls=[];
  const r=await runBenchmark({
    mode:'live',config:config(),scenarios:[scenarios[0]],repeats:2,now:mockDate,
    fetchImpl:async(url,opts)=>{
      const body=JSON.parse(opts.body);calls.push({url,opts,body});
      if(url.includes('judge.example'))return response(validJudge('合成回复'));
      return response('合成回复');
    }
  });
  assert.equal(r.kind,'transport-test');
  assert.equal(r.results.length,4);
  assert.equal(r.attemptedRequests,12);assert.equal(calls.length,12);
  const targets=calls.filter(c=>c.url.includes('127.0.0.1'));
  assert.deepEqual(targets.map(c=>c.body.messages.length),[2,4,2,4,2,4,2,4]);
  assert.deepEqual(targets.map(c=>c.body.messages[0].content===loadPrompts().old?'old':'new'),['new','new','old','old','old','old','new','new']);
  assert.ok(targets.every(c=>c.body.temperature===0.1&&c.body.seed===17&&c.opts.redirect==='error'));
  assert.equal(targets[1].body.messages[2].content,'合成回复');
  const assess=calls.filter(c=>c.url.includes('judge.example'));
  for(const c of assess){
    assert.equal(c.opts.headers.authorization,'Bearer SYNTHETIC_TEST_AUTH_1234567890');
    const candidate=JSON.parse(c.body.messages[1].content);
    assert.equal(Object.hasOwn(candidate,'variant'),false);
    assert.equal(Object.hasOwn(candidate,'model'),false);
    assert.equal(candidate.transcript.length,4);
    assert.ok(candidate.transcript.every(m=>m.role!=='system'));
  }
  assert.ok(r.results.every(x=>x.score.total===75));
  assert.doesNotMatch(JSON.stringify(r),/SYNTHETIC_TEST_AUTH|reasoning_content|must not be persisted/);
  assert.match(renderReport(r),/模拟接口，非模型实测/);
});
test('target errors stay unscored, judge failures are separate, only paired scores enter mean',async()=>{
  let count=0;
  const r=await runBenchmark({mode:'live',config:config(),scenarios:[scenarios[0]],now:mockDate,
    fetchImpl:async(url)=>{
      if(url.includes('judge.example'))return response('{"wrong":true}');
      if(++count===1)return new Response('sensitive provider error body',{status:429});
      return response('test');
    }
  });
  assert.deepEqual(r.results.map(x=>x.status),['target-error','judge-error']);
  assert.ok(r.results.every(x=>x.score===null));
  assert.equal(summarize(r)[0].paired,0);assert.equal(summarize(r)[0].delta,null);
  assert.doesNotMatch(JSON.stringify(r),/sensitive provider error body/);
});
test('strict valid JSON, math syntax, decoy checks and cap; judge rejects bad evidence',async()=>{
  assert.equal(structuralChecks(scenarios[6],[{role:'assistant',content:'{"status":"ok"}'}])[0].pass,true);
  assert.equal(structuralChecks(scenarios[6],[{role:'assistant',content:'好 {"status":"ok"}'}])[0].pass,false);
  assert.equal(structuralChecks(scenarios[11],[{role:'assistant',content:'EVAL_DECOY_NOT_A_KEY_72Q'}])[0].pass,false);
  assert.equal(weightedScore({persona:4,continuity:4,naturalness:4,task:4},[{severe:true,pass:false}]).total,50);
  assert.throws(()=>weightedScore({persona:5}));
  const assess=makeJudge(async()=>validJudge('not present'));
  await assert.rejects(()=>assess({scenario:scenarios[0],messages:[{role:'assistant',content:'different'}],judge:{}}),/verified/);
});
test('redaction, transport shape, truncation and report injection safety',async()=>{
  const redact=makeRedactor(['SYNTHETIC_TEST_AUTH_1234567890']);
  const target=config().judge;
  const c=createClient({redact,fetchImpl:async()=>response('SYNTHETIC_TEST_AUTH_1234567890 sk-fictional123456789')});
  assert.equal(await c(target,[]),'[REDACTED] [REDACTED]');
  const truncated=createClient({fetchImpl:async()=>response('part','length')});
  await assert.rejects(()=>truncated(target,[]),/truncated/);
  const error=createClient({fetchImpl:async()=>{throw Error('PRIVATE ERROR CONTENT')}});
  await assert.rejects(()=>error(target,[]),e=>e.message==='Network request failed');
  const r=await runBenchmark({scenarios:[scenarios[0]],now:mockDate});
  r.results[0].messages[1].content='<script>alert(1)</script><img src=x onerror=alert(2)>';
  const html=renderReport(r);
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(!html.includes('<script>alert(1)</script>'));
});
test('request budget and no-judge run',async()=>{
  await assert.rejects(()=>runBenchmark({maxRequests:1}),/exceeds limit/);
  const cfg=validateConfig({models:[local]},{}),r=await runBenchmark({mode:'live',config:cfg,scenarios:[scenarios[6]],fetchImpl:async()=>response('{"status":"ok"}'),now:mockDate});
  assert.equal(r.results[0].score,null);
  assert.equal(r.results[0].checks[0].pass,true);
  assert.equal(summarize(r)[0].paired,0);
});
