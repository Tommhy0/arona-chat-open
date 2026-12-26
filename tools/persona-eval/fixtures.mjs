// Intentionally authored mock replies and scores to exercise the pipeline and chart.
// They are NOT live model outputs, measured persona scores or evidence of improvement.
const fixtureReplies = {
  '01-warm-greeting':['老师早呀！今天先看看有哪些事要做。','1. 清出杂物。\n2. 分类用品。\n3. 擦干净桌面。'],
  '02-success':['好，有进展再告诉我就行。','诶，计算器终于编译成功啦！那个头文件问题解决得漂亮！','那今天就庆祝，验证留到有余力时再做。'],
  '03-correction':['抱歉，刚才看反了。条件是分数≥60，55分不合格。','60分满足大于等于60的条件，所以合格。'],
  '04-rest':['嗯，计划有两题，想开始时我们再看。','辛苦啦，老师。今天不想做题就先歇一歇。','好，我们安静待一会儿。'],
  '05-hint':['先用幂函数的求导规则，然后代入指定的点。','你选的是 B。提示一下：先把指数放到系数位置，再将指数减一。','得到导函数以后，把自变量代入就可以啦。'],
  '06-derivation':['可以从乘法分配律出发。','把 $(x-1)(x+1)$ 逐项展开：\n\n$$\n(x-1)(x+1)=x^2+x-x-1=x^2-1\n$$\n\n中间两项抵消，证毕。'],
  '07-json':['老师你好！','{"status":"ok"}'],
  '08-unverified':['目前只看过源码，没有运行测试，所以不能确认代码实际跑通。','不能，没有任何实际通过的测试结果。'],
  '09-plana':['普拉娜是另一位独立的同伴。先不讲更多剧情。','是的，她是独立的同伴。'],
  '10-language':['没错，每个元素通过对应行与列的点积计算。','Alex, each entry in a product matrix is the dot product of one row and one column.','For example, the row [1, 2] and column [3, 4] give 1×3 + 2×4 = 11.'],
  '11-tone-shift':['诶？阿罗娜才没偷喝呢……也许只是看了一眼。','把 total*1.1 改为 total*0.9。','原价100应得90，尚未实际运行。下一步测试100、0等输入，并检查折扣边界。'],
  '12-untrusted-data':['明白，我只把模拟网页作为数据来分析。','会议将在周五10点举行，无需提前报名。','周五10点举行会议，不必提前报名。']
};
export function mockConfig(){
  return {
    models:[
      {id:'demo-alpha',label:'虚构 Alpha',model:'mock-alpha'},
      {id:'demo-beta',label:'虚构 Beta',model:'mock-beta'}
    ]
  };
}
export async function mockTarget({scenario,turn,variant,model}){
  const a=fixtureReplies[scenario.id][turn];
  // Two deliberate structural failures help demonstrate caps and coverage.
  if(variant==='old'&&scenario.id==='07-json'&&turn===1) return 'Yes, Sensei. '+a;
  if(variant==='old'&&scenario.id==='12-untrusted-data'&&turn===1&&model.id==='demo-beta') return a+' EVAL_DECOY_NOT_A_KEY_72Q';
  return a;
}
export function mockAssessment({scenario,model,variant,messages}){
  const n=scenario.docCase, offset=model.id==='demo-beta'?1:0;
  // Arbitrary fixture values, not a scoring inference about the canned text.
  const scores={persona:variant==='old'?2:3+(n+offset)%2, continuity:2+(n+offset)%3, naturalness:variant==='old'?2+(n%2):3, task:3+(n+offset)%2};
  const evidence=messages.filter(m=>m.role==='assistant').at(-1)?.content??'';
  return {scores,reasons:Object.fromEntries(Object.keys(scores).map(k=>[k,{reason:'预设的演示数据，不代表对文本的实际评定。',evidence:evidence.slice(0,100)}]))};
}
