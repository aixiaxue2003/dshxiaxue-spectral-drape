# dshxiaxue · Spectral Drape（光谱点阵帷幕）

给 DeepSeek Harness 铺一层会呼吸的 WebGL 点阵帷幕：规则点阵披在斜放的布面上，褶皱处压成发光的丝线，背光面沉进暗部。

![DSH 里的实际效果](assets/screenshots/01-app.png)

预览视频（10s，1280×720）：[assets/preview.mp4](assets/preview.mp4)

## 效果

- **不规则深坑**：噪声场切出来的坑，形状自己慢慢变形；开「随机」才明显动，平时几乎静止。
- **单圈涟漪**：点一下布面出一圈硬边水波，多次点击的圈会互相穿过、叠加。
- **布下的小鱼「小小」**：一只胖嘟嘟的小肥鱼，随机每 3–43 分钟游过一次（每次 26–60 秒），绕着圈游；被点击涟漪扫过会被推一下、改向，同时自己甩一圈小涟漪回去搅动帷幕。**想立刻看它：按 `Ctrl+Alt+X`**（会把它叫到布面中间，放大一点停 20 秒）。想立刻看：控制台 `__sdrapeSpawnCreature()`。
- **开场动画**：白光 → 白色粒子聚成 DeepSeek 鲸鱼（白转浅蓝紫）→ 亮起 → 光落下时出字 → 进主界面，约 5.7 秒，点/按键可跳过。「离开」按钮播放散场动画。
- **参数面板**：右键边缘按钮或 `Ctrl+Alt+D`。分组为点阵/褶皱/速度/性能，带「随机」慢漂移和「恢复默认」。

![点阵帷幕](assets/screenshots/02-drape-ripple.png)

## 渲染器：WebGL 优先，Canvas 2D 兜底

同一份视觉有两条渲染路径，默认 `renderer: 'auto'`：

1. 启动时先在一个一次性画布上探测 WebGL（真画布因此不会被绑死在某一种上下文上）；
2. 探测失败，或着色器/链接着色器失败、`webglcontextlost`、3 秒不出帧——任一条命中就自动切到**纯 Canvas 2D**，不黑屏、不留残样式；
3. 两条路都失败：画布与 shell 样式全部移除、界面保持原样，面板状态显示「已安全回滚」。

Canvas 2D 版做了什么：把噪声层（坑洞/交叉褶）烘焙成带 padding 的高度场，**大褶皱每帧实时算**（解析正弦 + 解析导数求法线），所以布是真的在折、在起伏，不是一张图在平移；再加上与 WebGL 完全相同的相机矩阵投影和一层景深（远处沉进暗部）。绘制按亮度/颜色分 64 桶，每桶一次 `fillStyle` + 一条 `arc` 路径批量填圆点（抗锯齿边，不是方块），`lighter` 加法混合。渲染分辨率固定 1x、点数 ≤ 2.5 万、默认 30fps。

实测（1600×900，`--disable-gpu --disable-software-rasterizer --disable-webgl`，连续 300 帧）：单帧 p95 **3.2ms**，22826 点。褶皱的演化靠采样窗口慢漂移实现（不是每帧重算噪声），光照做了简化——去掉了每点的光晕。

交互只有点击：**鼠标悬停不产生任何效果**（之前会跟着光标顶出一个亮圈），点击才激起一圈涟漪。

想强制走某一路：`localStorage['dsh-spectral-drape:params']` 里带 `"renderer": "2d" | "webgl" | "auto"`；面板状态栏会显示当前实际用的是哪一路。

WebGL 走的是**低配档**：内部渲染缓冲按 64 万像素封顶（1600×900 的窗口实际画 1066×600，再由 CSS 拉伸铺满，点阵本来就是软的，看不出来），点数上限 2.4 万，建上下文时依次尝试 high-performance → default → low-power → 无参数 → 裸 webgl，某个驱动不吃哪一档就换下一档。弱 GPU 上这一步比什么都管用。

不需要 DSH、不需要 WebGL 的独立 2D 演示页：`app/index2d.html`（在仓库 workbench 里，可 `python -m http.server` 或任意静态服务打开）。

## 安装

```bash
dsh plugin --profile web add <包地址或本地目录>
```

安装后在对应 profile 重启 DeepSeek Harness。

## 参数

参数即时生效并自动保存（localStorage `dsh-spectral-drape:params`）。

| 组 | 参数 |
| --- | --- |
| 点阵与颜色 | 密度、点大小、柔和度、亮度、色彩偏移、像素比上限、主体/高光/背景色 |
| 褶皱与视角 | 丝束、振幅、频率、宽度、深度、种子、交叉褶、坑洞（0–1.5）、不规则（0–1）、俯仰/偏航/旋转/缩放 |
| 速度与交互 | 演化速度、涟漪力度 |
| 性能 | 渲染精度、帧率上限 |

## 边界

- 只在深色主题下绘制；浅色主题下画布隐藏，界面保持原样。
- 纯装饰：不改会话、工具与配置；关掉面板不影响应用功能。
- 关闭「启用帷幕」会移除画布与所有监听。
- Canvas 2D 兜底版只负责「一定有图」：没有每点光晕、没有 DPR 超采样，帧率与点数按上面的预算封顶；面板、随机漂移、`Ctrl+Alt+X` 叫小小、离场动画都保留。

## 截图

![开场动画](assets/screenshots/06-boot-whale.png)

![起光](assets/screenshots/04-boot-light.png)
![聚拢](assets/screenshots/05-boot-gather.png)
![涟漪扩散](assets/screenshots/03-ripple-wide.png)
