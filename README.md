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
| 速度与交互 | 演化速度、鼠标力度、涟漪力度 |
| 性能 | 渲染精度、帧率上限 |

## 边界

- 只在深色主题下绘制；浅色主题下画布隐藏，界面保持原样。
- 纯装饰：不改会话、工具与配置；关掉面板不影响应用功能。
- 关闭「启用帷幕」会移除画布与所有监听。

## 截图

![开场动画](assets/screenshots/06-boot-whale.png)

![起光](assets/screenshots/04-boot-light.png)
![聚拢](assets/screenshots/05-boot-gather.png)
![涟漪扩散](assets/screenshots/03-ripple-wide.png)
