# 维护和复测

这份仓库是 DSH 桌面体验版的运行目录。桌面壳在 `out/`，工作台代码在 `packages/` 和 `workbenches/`。启动时先按锁文件安装依赖，再在**当前目录**应用 `patches/` 和 `overlays/`。不要单独复制工作台目录来启动。

## 普通会话怎么选工作台

1. 启动时读取 `workbenches/*/manifest.json`。每台声明名字、能做的事、所需信息、是否要确认和两个例句。第三方示例「留座」还带自己的页面和业务逻辑。
2. 普通会话先在本机筛选候选。只有这四台时，模型能看到每台的简介和总计最多四个候选操作。应用更多时省略整份简介，按相关性取候选。没找到合适动作还可以再搜，单轮最多补搜两次。页面源码、草稿全文、排期没有随清单传入。
3. 模型结合对话选择是否调用、用哪个操作、要补哪些信息。运行时检查候选、参数和启用状态。只注册一个工作台工具，限制每轮一次实际业务操作。点名时只提供点名对象，台内对话只提供当前工作台。推荐卡不执行操作。
4. 轻发存稿、导图新建会返回本机结果。反馈和预订先显示待确认卡，确认后才写。发布请求只引导准备草稿。会话和工作台的关联单独保存，不授予额外读取权限，也不会让下次普通提问固定落到那一台。

如果问“能做什么”时漏报了某个功能，先看清单的简介。操作候选只覆盖当轮最匹配的几项，不能当作全部能力。

## 怎么复测

在仓库根目录运行。测试使用单独的临时用户数据，每次都是新的。截图输出到 `.qa/`。默认测试只访问本机模拟服务。运行可选的在线测试时，先将 `DSH_TEST_MODEL_CONFIG` 设为仓库外的专用测试配置路径，配置格式可参考 `tests/model.yml`。模型地址由测试者提供，密钥通过 `PREVIEW_TEST_KEY` 读入。只有开启在线测试时，示例会话、引用和截图才会发送给对应服务。

```sh
node tools/launch.mjs --check
node --test tests/registry.test.mjs tests/updates.test.mjs tests/studio.test.mjs
node tests/run.mjs smoke
node tests/run.mjs tour
DSH_SAMPLE_NO_KEY=1 node tests/run.mjs studio
node tests/run.mjs studio-ai
node tests/run.mjs studio-catalog
DSH_SAMPLE_NO_KEY=1 node tests/run.mjs tour
node tests/run.mjs current
node tests/run.mjs library
node tests/run.mjs retitle
node tests/run.mjs revise
node tests/run.mjs quick
node tests/run.mjs switch
node tests/run.mjs pin-layout
node tests/run.mjs mention
node tests/run.mjs choice
node tests/run.mjs association
node tests/run.mjs guards
node tests/run.mjs rename
node tests/run.mjs inbox-list
```

新资料直接进入目录。`tour` 检查空白开始、跳过与重放、安装个人任务、试录、推进、临时置顶、直接切回原生会话、重新打开和编辑。测试数据只写入独立资料。

`studio` 覆盖手动制作、试填、悬浮与固定、安装并带入、继续制作、升级保存、未提交输入、卸载重装、复制模板和不带记录。`studio-ai` 使用本地测试服务验证生成、取消和确认写入。切换到测试人员配置的在线模型时，它还会生成新日期字段并验证撤销。`studio-catalog` 循环安装和打开全部 11 个本机工具，为每个工具输入记录，离开后再次核对。

制作页使用本机配置的默认模型。`studio/model.mjs` 只解析文本、字段、布局、操作和指标，渲染器是随版本发布的固定页面。制作时只发送描述和已有设计。实际使用时，只有当前工作台的原生会话可调用它的记录操作。本机校验字段、单一目标、版本与会话，用户确认前不提交写入。卸载保留本机记录。

查询当前内容时，工作台按发消息时的文档或问题标识定位。只读查询按需返回名称和状态，原文和图片用显式引用或截图。草稿和导图列表显示最近八份，点击时按标识找原件。反馈箱的列表在本机读标题，原话和处理笔记不随状态查询发送。第三方留座用自己的消息通道传递时段选择，预订、改期和取消都要重新核对版本号并由用户确认。

默认回归用本地响应检查卡片、确认按钮、储存与关联，也会检查无效操作、停用后的候选和工具协议文本。程序日常启动不加载这些测试响应。

`rename` 和 `inbox-list` 也支持下方的真实模型开关。前者在两处同名节点中框选一支，核对确认前后、持久化、定位、撤销及手改冲突。后者从普通会话查询最近反馈，在窄窗口点进第二条，回到浮窗查待处理，变更状态后核对卡片和列表。测试用独立目录和示例数据。

以下命令适用于 macOS 的终端。Windows PowerShell 可先设置 `$env:DSH_SAMPLE_MODEL="1"`、`$env:CASE="qf"`，再运行同一个 Node 命令。

```sh
export DSH_SAMPLE_MODEL=1 FRESH=1
for caseName in tour current library retitle revise help draft feedback book real choice; do
  node tests/run.mjs "$caseName" || break
done
CASE=prep node tests/run.mjs choice
REL=1 node tests/run.mjs real
for desk in qf fb map seat; do
  CASE="$desk" node tests/run.mjs inside || break
done
```

## 结果怎么判

- 轻发要回读草稿箱中的标题和正文。反馈箱和留座要核对确认前后记录数。导图要看编辑器打开的文档标识和节点内容。
- 推荐两台时先检查关联列表没有变。打开一台再回来、删除点名、停在确认卡都不应改变列表。保存一条反馈后只出现反馈箱。再手动添加导图、解除导图，反馈箱应保留。
- 每个工作台先问能做什么，再让模型复述引用，最后框选一块不同的内容提问。既检查请求里确实有图片，也要对着截图核对模型读出的字。仅检查请求格式无法证明识别正确。
- Windows 的 Actions 运行真实 Electron 窗口和本地测试响应，不使用个人密钥。没有对接社交平台、公司会议室或真实邀请系统。

## 置顶和收藏

运行 `node tests/run.mjs pin-layout`，用隔离资料检查以下行为。

- 侧栏子项相对父级的图标中心和标题均缩进 12px，无连接线。悬停、键盘聚焦或触屏长按单行才出现图钉。已置顶项留在原位置，未置顶项临时显示在首位。直接点新会话或历史会话可回到原生对话。
- 列表中的收藏、置顶保持可见。安装后无需再点启用，原位可打开。卸载需要确认，取消或按 Esc 保持原状，确认后可撤销。核对从使用中的工作台返回目录、卸载、重载、重装后草稿和收藏仍在。
- 验证三种侧栏样式、折叠、按页恢复默认、旧偏好迁移、窄屏和浅色。可安装的卡片应能进入真实工具。用 `node tests/run.mjs guards` 检查卸载的工作台不会参与普通会话的工具选择。

## 安装包验收

从带签名的发布快照执行 `node tools/launch.mjs --check` 和 `node tools/desktop/build.mjs .qa/native`。Mac 上构建 DMG，Windows 构建机需安装 Inno Setup 6。实际的构建和安装回归见 `.github/workflows/desktop.yml`。安装包没有内置模型密钥。首次打开可以跳过工作台引导，进入「设置 → 模型」自行配置。

把 `DSH_TEST_DESKTOP` 设为安装后的程序路径。测试直接运行该程序，不传项目路径。用 `DSH_SAMPLE_NO_KEY=1` 运行 `node tests/run.mjs settings` 和 `node tests/run.mjs tour`，检查空白环境、添加模型入口和任务录入。取消这个环境变量后运行 `node tests/run.mjs studio-ai` 验证制作及台内对话。

用 `DSH_SAMPLE_NO_KEY=1 node tests/run.mjs floating` 检查四个工作台。依次从标题拖动、单击新建、输入草稿、点回正文，再展开核对位置和草稿。反馈箱还会检查保存批注、窄屏布局和继续选取。用 `DSH_SAMPLE_NO_KEY=1 node tests/run.mjs glance` 检查留座里的排期、表单焦点和收起方式。

## 体验版更新

第 12 版起，启动约 12 秒后自动检查，之后每小时检查一次。电脑睡眠错过检查时间时，回到体验版会补查。有新版时，左下角应显示版本号和更新摘要，当前输入框保留焦点。点「查看更新」应打开详情，由使用者决定何时安装。

点「稍后提醒」后，24 小时内重启体验版不应再次提示同一版，手动「检查更新」仍可打开详情。出现更高版本时应立即恢复提醒。复测时同时检查 428 像素宽的窗口、首次引导和更新对话框，确保提醒不会挡住操作。

### Windows x64

双击安装程序，完成后检查桌面和开始菜单里的 DSH Desktop Preview。它们应指向当前用户目录里的同一个程序。第一次打开应能看到四个工作台。在「工作台 → 检查更新」里，有新版时点「下载桌面版」，退出体验版后运行新安装包。此版本需要手动运行 EXE。

复测时先在轻发写一条未发布的草稿，完全退出后覆盖安装，再从桌面打开核对草稿。用同一版本覆盖安装只能验证数据保留。要验证跨版本更新，还需要从前一版检查新版本，下载并安装后核对版本号。

### Apple 芯片 Mac

打开「工作台 → 检查更新」。有新版时，点「更新并重启」。下载中可以取消。安装前若 DSH 提示还有任务，取消退出会保留已校验的安装包，可以稍后在本次运行内重启。

- 安装版只接受同一公开仓库的正式版本，版本号必须递增。缺少签名时只提供手动下载。
- 更新在应用旁的临时目录完成。安装前检查发布者签名、文件大小、SHA-256、应用标识、代码签名和清单。体验版退出后才交换两个应用目录。新版启动并连上窗口后才清理旧副本。如果新版无法启动，助手会尝试回退。
- 需要当前用户拥有体验版并且能写入所在文件夹。不要在 DMG 中运行。安装包无 Apple 公证，系统可能另行提示。
- 会话、草稿和设置位于独立的体验版数据目录。回归时向轻发写入一段测试文字，点更新，等应用自动打开后再核对稿件和版本。不要用生产资料做测试。

### 发布者检查

在发布机器上运行 `node tools/desktop/sign-update.mjs "/path/DSH Desktop Preview.app" "/path/DSH-Desktop-mac-arm64.dmg"`。使用本次构建输出的应用和 DMG。将同目录生成的 `DSH-Desktop-mac-arm64.dmg.json` 与对应安装包一起附到同一条 Release。发布前比对远端文件大小和摘要。签名密钥仅留在发布机器。

### 旧版源码启动方式

使用 Release 的 DSH-Workbench.zip 启动后，体验版自动匿名读取 GitHub 最新发布信息，只识别 preview- 加递增版号的正式版本。下载地址始终指向同一公开仓库的指定版本，安装前验证发布签名和每个文件。首次从第 1 版切换时，在旧版选择新版 ZIP 一次即可。

更新先检查签名、逐文件校验内容，再到独立目录准备依赖。全部成功才切换下次启动的目录。原解压目录和本机记录保留。如果新版启动异常，完全退出体验版，在原解压目录运行 `node tools/launch.mjs --original` 可临时使用原版。请保留原目录。

可运行 `node --test tests/updates.test.mjs` 和 `node tests/run.mjs updates` 检查签名、路径、版本、失败恢复和桌面、窄屏更新入口。
