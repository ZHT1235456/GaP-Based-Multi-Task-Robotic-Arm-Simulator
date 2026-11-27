# 基于GaP的机械臂多任务模拟

**GaP-Based Multi-Task Robotic Arm Simulator** 是一款 Windows 桌面仿真软件。可以让机械臂分拣随机摆放的工件、从流水线上取件，也可以观察夹爪怎样捏起布边并折叠短袖。分拣工位支持输入中文任务，在本机生成计算图和 Python 判定代码，再用仿真反馈修订策略。

[下载 Windows 版 v0.1.0](https://github.com/ZHT1235456/GaP-Based-Multi-Task-Robotic-Arm-Simulator/releases/tag/v0.1.0) · [阅读软件开发日志](docs/development-log.pdf) · [查看 LaTeX 源文件](docs/development-log.tex)

![软件工作台实拍。左侧是机械臂、随机工件和六个料盒，右侧是当前执行的 GaP 计算图。](docs/figures/workbench.png)

## 运行一次分拣

1. 在 Release 的 **Assets** 中下载 Windows 可执行文件。双击后默认全屏，右上角的「窗口模式」可以切换显示方式。桌面版使用 Microsoft Edge WebView2 运行时。
2. 选择「随机工件分拣」，将「分类依据」设为「按颜色」，输入布局种子 `42`，点击「开始分拣」。整批共有 18 件，橙、绿、黄、蓝、紫、红六种颜色各有 3 件。
3. 在右侧计算图切换「控制流」或「数据流」。点击「计算目标盒」可以查看代码。选择「单步」，可以观察当前工件的颜色、目标盒以及下一次节点转移。

保持种子不变并切换到「按形状」，还可以用同一批工件比较圆法兰、定位块、六角螺母、齿轮、三角板和轴套的去向。

## 给机械臂一项新任务

在「任务生成」选择「流水线分拣」和「分拣专用小模型 · 离线」，将试验种子设为 `42`，输入下面的指令。

> 先把两个红色工件放进 E 盒，再把一个蓝色工件放进 A 盒，其余工件保持原位。

点击「生成并试跑」。程序用 20 个布局比较候选图，再用另外 16 个布局验证初始图和选中图。这个例子中，初始图完成 8 个验证布局，修订图完成 16 个，48 件工件全部通过入盒复核。「载入工位」可以播放选中的策略，「导出策略」可以保存计算图、Python 文件和试验记录。

| 流水线分拣 | 短袖折叠 |
| --- | --- |
| ![俯视输送带与六个已装好工件的料盒](docs/figures/conveyor.png) | ![夹爪捏住布边，沿折线翻起衣袖](docs/figures/folding.png) |
| 光电定位点停带抓取，支持单批运行和连续换盒供料。 | 平铺短袖依次内折两侧、上翻下摆，每一折松爪后检查边缘和层高。 |

## 从源码运行

项目使用 Three.js、Vite 和 Tauri 2。前端可使用 Node.js 22.12 或更新版本。构建 Windows 桌面版还需要 Rust、Microsoft C++ Build Tools 和 WebView2。[Tauri 的 Windows 环境配置](https://v2.tauri.app/start/prerequisites/)

```powershell
npm ci
npm run desktop
```

`npm run dev` 启动浏览器版，`npm test` 运行回归测试，`npm run release` 将单文件桌面程序写入 `release/`。要重编译中文日志，在安装中文字体包和 XeLaTeX 的 TeX Live 环境中运行以下命令。

```powershell
cd docs
latexmk -xelatex development-log.tex
```

## 实现与资料

- `src/policy/` 实现工位、计算图执行、抓取和几何复核。`src/view/` 根据同一份仿真状态绘制机械臂、工件和衣片。
- `src/generation/` 将任务编译为图和脚本、试跑候选图，并保存各版本成绩。[专用模型的训练与复现](scripts/specialist/README.md)
- Graph-as-Policy 研究提出用带数据与控制连接的技能图表示机器人策略，并通过仿真试跑修订图。本项目在桌面机械臂仿真中实现这一方法。[GaP 论文](https://arxiv.org/abs/2607.05369) · [研究项目主页](https://graph-robots.github.io/gap/)
