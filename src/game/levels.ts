/** 三消改版 定稿 9 关（stacks 底→顶，最后一个=可拿的顶；车 7 格；凑满3同色自动运走） */
// 关卡数据类型（内联定义，本文件不依赖其它文件，程序可直接引用）
export type Level = {
  name: string;
  slotCount: number;
  stacks: string[][];
  /** 3 星阈值：不用道具通关，且本局车格最高占用 ≤ 此值 → 3 星 */
  star3MaxPeak: number;
};
export const LEVELS: Level[] = [
  { name: "第1关 · 红的黄的分开放", slotCount: 7, star3MaxPeak: 4, stacks: [["红"], ["红"], ["红"], ["黄"], ["黄"], ["黄"]] },
  { name: "第2关 · 压着的要先拿上面", slotCount: 7, star3MaxPeak: 4, stacks: [["红", "黄"], ["黄", "红"], ["黄", "红"]] },
  { name: "第3关 · 多了一种颜色", slotCount: 7, star3MaxPeak: 6, stacks: [["红", "黄", "蓝"], ["黄", "蓝", "红"], ["蓝", "红", "黄"]] },
  { name: "第4关 · 四种都来了", slotCount: 7, star3MaxPeak: 5, stacks: [["黄", "蓝", "红"], ["绿", "绿", "红"], ["绿", "红", "黄"], ["蓝", "蓝", "黄"]] },
  { name: "第5关 · 先看压着啥", slotCount: 7, star3MaxPeak: 5, stacks: [["红", "红", "黄", "黄"], ["蓝", "绿", "绿", "红"], ["绿", "黄", "红", "蓝"], ["蓝", "红", "红"]] },
  { name: "第6关 · 一层一层揭", slotCount: 7, star3MaxPeak: 5, stacks: [["蓝", "绿", "黄", "红", "黄"], ["绿", "绿", "黄", "黄", "红"], ["红", "黄", "蓝", "红"], ["红", "蓝", "黄", "红"]] },
  { name: "第7关 · 轻松整理日", slotCount: 7, star3MaxPeak: 5, stacks: [["绿", "蓝", "蓝"], ["黄", "红", "红"], ["红", "黄", "绿"], ["绿", "蓝", "红"], ["黄", "红", "红"]] },
  { name: "第8关 · 都埋着", slotCount: 7, star3MaxPeak: 5, stacks: [["黄", "蓝", "红", "蓝", "黄"], ["黄", "蓝", "红", "绿"], ["蓝", "黄", "蓝", "红"], ["红", "绿", "黄", "红"], ["绿", "红", "黄", "蓝"]] },
  { name: "第9关 · 五堆一起看", slotCount: 7, star3MaxPeak: 5, stacks: [["黄", "蓝", "红", "黄", "红"], ["绿", "蓝", "红", "蓝", "绿"], ["绿", "黄", "蓝", "黄"], ["黄", "蓝", "红", "蓝"], ["红", "红", "黄"]] },
];

/** 评星（只在通关时调用）：
 *  用过道具 → 最多 2 星：道具 ≤1 次 = 2 星，≥2 次 = 1 星。
 *  没用道具 → 本局车格最高占用 peakSlots ≤ star3MaxPeak 得 3 星，否则 2 星。
 *  peakSlots = 本局任意时刻车上件数的最大值（自动打包之后计数；失败那一刻车上是满的，也计入）。 */
export function starsFor(level: Level, peakSlots: number, itemsUsed: number): 1 | 2 | 3 {
  if (itemsUsed >= 2) return 1;
  if (itemsUsed === 1) return 2;
  return peakSlots <= level.star3MaxPeak ? 3 : 2;
}
