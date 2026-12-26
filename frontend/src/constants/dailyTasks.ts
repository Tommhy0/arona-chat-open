export interface DailyTaskCard {
  num: string;
  tag: string;
  title: string;
  desc: string;
  prompt: string;
}

export const DAILY_TASK_CARDS: Record<"arona" | "plana", readonly DailyTaskCard[]> = {
  arona: [
    {
      num: "01",
      tag: "阿罗娜",
      title: "什亭之匣日常签到",
      desc: "顺便问问今天的草莓牛奶还在不在",
      prompt: "阿罗娜，早上好！今天的草莓牛奶没有偷偷喝光吧？我们开始处理今天的任务吧。",
    },
    {
      num: "02",
      tag: "协作整理",
      title: "拆解复杂待办清单",
      desc: "把一团乱麻理成清晰的执行步骤",
      prompt: "帮我把下面这个大目标拆成今天就能落地的 3 个小步骤，每一步简洁明了。",
    },
    {
      num: "03",
      tag: "答疑核对",
      title: "检查解题步骤",
      desc: "先看我的答案再指出最早出错的地方",
      prompt: "我做了一道数学推导，请帮我逐行核对是否有错并保留我原来的答案。",
    },
  ],
  plana: [
    {
      num: "01",
      tag: "普拉娜",
      title: "简明汇报与快速启动",
      desc: "直接切入重点、梳理风险与边界",
      prompt: "普拉娜，确认上线。请帮我用最精炼的要点梳理当前方案的潜在边界风险。",
    },
    {
      num: "02",
      tag: "技术评审",
      title: "架构取舍与方案对比",
      desc: "给出关键权衡维度与明确推荐",
      prompt: "我有两种实现路径，请帮我提炼最核心的权衡点并直接给出推荐意见。",
    },
    {
      num: "03",
      tag: "前辈日常",
      title: "聊聊阿罗娜前辈",
      desc: "不含主线剧透的什亭之匣日常交流",
      prompt: "普拉娜，阿罗娜前辈现在是不是又趴在课桌上打盹啦？顺便跟我说说你今天的状态吧。",
    },
  ],
};
