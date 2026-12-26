#!/usr/bin/env node
import {readFileSync,mkdirSync,writeFileSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {scenarios} from './scenarios.mjs';
import {runBenchmark,validateConfig,loadPrompts} from './evaluate.mjs';
import {renderReport,summarize} from './report.mjs';
import {mockConfig} from './fixtures.mjs';

const help=`Usage / 使用:
  node tools/persona-eval/run.mjs --mock --out tmp/persona-demo
  node tools/persona-eval/run.mjs --live --config ./local-models.json --out tmp/persona-live --repeats 2
  node tools/persona-eval/run.mjs --list-cases
  node tools/persona-eval/run.mjs --report-from tmp/persona-live/results.json --out tmp/persona-rerender

--mock                 默认：完全离线的合成演示；数值非模型实测
--live                 明确允许向配置的模型端点发送合成场景（可能产生费用）
--config FILE          --live 必须提供配置，密钥由环境变量读取
--repeats N            每模型、场景、版本重复 1–10 次（默认 1）
--case ID              仅运行指定场景；可重复使用
--out DIR              输出 results.json / report.html（默认 tmp 下时戳目录；避免覆盖已有结果）
--max-requests N       请求总数保护（默认 1000；不重试）
--timeout-ms N         每请求超时 1000–300000ms（默认 45000）
--list-cases           列出12种场景
--report-from FILE     只重渲染已有结果，不调用模型
--help                 显示帮助`;
function safeInt(v,name,defaultValue){if(v===undefined)return defaultValue;const n=Number(v);if(!/^\d+$/.test(v)||!Number.isSafeInteger(n)||n<1)throw new Error(name+' must be a positive integer');return n;}
async function main(){
  const {values:v}=parseArgs({options:{
    mock:{type:'boolean'},live:{type:'boolean'},config:{type:'string'},repeats:{type:'string'},
    case:{type:'string',multiple:true},out:{type:'string'},'max-requests':{type:'string'},
    'timeout-ms':{type:'string'},'list-cases':{type:'boolean'},'report-from':{type:'string'},help:{type:'boolean',short:'h'}
  }});
  if(v.help){console.log(help);return;}
  if(v['list-cases']){for(const s of scenarios)console.log(s.id+'  '+s.title+'  '+s.transition);return;}
  if(v.mock&&v.live)throw new Error('--mock and --live are mutually exclusive');
  if(v['report-from']&&(v.live||v.mock||v.config||v.case||v.repeats))throw new Error('--report-from cannot be combined with execution options');
  const out=resolve(v.out??('tmp/persona-eval-'+new Date().toISOString().replace(/[:.]/g,'-')));
  if(existsSync(resolve(out,'results.json'))||existsSync(resolve(out,'report.html')))throw new Error('Output exists; choose a new --out directory before running');
  let result;
  if(v['report-from'])result=JSON.parse(readFileSync(v['report-from'],'utf8'));
  else{
    if(v.live&&!v.config)throw new Error('--live requires --config FILE');
    if(v.config&&!v.live)throw new Error('--config must be used with explicit --live');
    const selected=v.case?scenarios.filter(s=>v.case.includes(s.id)):scenarios;
    if(v.case&&selected.length!==new Set(v.case).size)throw new Error('Unknown --case; use --list-cases');
    const repeats=safeInt(v.repeats,'--repeats',1),maxRequests=safeInt(v['max-requests'],'--max-requests',1000),timeoutMs=safeInt(v['timeout-ms'],'--timeout-ms',45000);
    const config=v.live?validateConfig(JSON.parse(readFileSync(v.config,'utf8'))):mockConfig();
    const projected=config.models.length*2*repeats*selected.reduce((s,c)=>s+c.turns.length+(config.judge?1:0),0);
    console.log(v.live?'LIVE: sending synthetic tests to configured endpoints; possible API cost.':'MOCK: local fixture simulation, no real model calls.');
    console.log('Max planned requests:',projected,'in',selected.length,'cases; judge:',config.judge?'enabled':'disabled/demo');
    result=await runBenchmark({mode:v.live?'live':'mock',config,scenarios:selected,prompts:loadPrompts(),repeats,maxRequests,timeoutMs,onProgress:p=>console.log(p.modelId,p.scenarioId,p.variant,'R'+p.repetition,p.status)});
  }
  mkdirSync(out,{recursive:true});
  // Do not silently overwrite reports from previous runs.
  writeFileSync(resolve(out,'results.json'),JSON.stringify(result,null,2)+'\n',{flag:'wx'});
  writeFileSync(resolve(out,'report.html'),renderReport(result),{flag:'wx'});
  for(const s of summarize(result))console.log(s.id,'paired:',s.paired+'/'+s.planned,'A:',s.old??'—','B:',s.new??'—','delta:',s.delta??'—');
  console.log('Saved',out);
  if(result.results.some(r=>r.status!=='ok'))process.exitCode=2; // partial report retained, automation sees failure
}
main().catch(e=>{console.error('Evaluation failed:',e?.message??'Unknown error');process.exitCode=1;});
