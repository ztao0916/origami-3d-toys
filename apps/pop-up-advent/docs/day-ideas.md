# Pop-up Advent · 后续主题灵感备忘（Day Ideas & Community Backlog）

## Day 11（预定主推）：圣诞玩具工作坊 · 循环工作台（Santa's Toy Workshop）
- **来源**：Bevan Ho (`@ho_bevan`) 建议（2026-12-09）：
  > *"Day 10 could be a workshop, something moving on a loop on the workbench. The pivot trick you just used would carry that too."*
  （原建议针对 Day 10；因 Day 10 已完成雪花摩天轮，顺延至 **Day 11** 优先实施。）
- **网格位置**：`index = 10`，`row = 2, col = 0`，`gx = -2, gz = 0`，世界坐标 `(-4.0, 0.0)`（第三排最左侧，位于 Day 6 滑冰池正前方）。
- **核心设计要点**：
  - **造型与防遮挡**：半开放式暖木/红绿折纸玩具工坊（前侧敞开的工作台面 + 镂空或偏低斜顶棚），避免遮挡后方的 Day 6 滑冰池与花环拱门。
  - **循环机关（`*_Pivot` 技巧）**：在工作台（workbench）上设置绕枢轴持续循环运转的**玩具传送带 / 旋转齿轮机关**（沿 `Workbench_Loop_Pivot` 带动迷你礼盒、木马或玩具齿轮不停循环移动，同时工作台旁可配暖黄台灯与圣诞精灵小工匠）。
  - **交互与粒子**：点击（poke）工坊可短暂加速工作台循环流水线，并迸发金色/红绿节日星屑或木工火花粒子。
