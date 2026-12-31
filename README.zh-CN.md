<div align="center">
  <img src="assets/icon.png" width="72" alt="">
  <h1>Open Skydive</h1>
  <p>用语音或文字操作已经打开的网页和桌面应用。</p>
  <p><a href="README.md">English</a> · <a href="#下载">下载</a> · <a href="assets/web-demo.gif">看网页操作实录</a> · <a href="#接入模型">接入模型</a> · <a href="LICENSE">MIT</a></p>
</div>

![离线旅行计划演示。橙色指针标出了收藏按钮，右侧显示收藏和添加备注两步。](assets/demo-zh.png)

**网站或业务系统已经登录了？** 点顶部「选择已有窗口」，选中你常用的浏览器或桌面应用。指令会作用在这个窗口里，保留当前标签页和登录状态。离线操作不用装浏览器扩展，也不用填 API 密钥。

## 下载

| Open Skydive 0.4.0 | 安装方法 |
| --- | --- |
| [Windows 11 · x64](https://github.com/topchen2025/open-skydive/releases/download/v0.4.0/Open-Skydive-0.4.0-win-x64.exe) | 按向导安装到当前用户，已包含运行时及简体中文、英文识别数据 |
| [Mac · 苹果芯片](https://github.com/topchen2025/open-skydive/releases/download/v0.4.0/Open-Skydive-0.4.0-mac-arm64.dmg) | macOS 14 及以上，打开镜像后拖入「应用程序」 |
| [Mac · Intel](https://github.com/topchen2025/open-skydive/releases/download/v0.4.0/Open-Skydive-0.4.0-mac-x64.dmg) | macOS 14 及以上，使用 Intel 版本镜像 |

这是预览版。Windows 安装包未签名，Mac 版使用临时签名，未经 Apple 公证。系统可能提示风险或阻止启动。可用[发布页的 SHA256SUMS](https://github.com/topchen2025/open-skydive/releases/tag/v0.4.0) 核对文件，也可以[从源码运行](#从源码运行)。

## 第一次使用

打开应用，点「运行示例」。左侧会收藏科莫湖行程，再添上一条「记得买船票」的备注。点刷新可以重来。示例完全离线，无需录屏权限。

想试一个真实网站，点「新建网页」，输入 `wikipedia.org`。要和动图一样直接打开英文词条，先把维基百科搜索框的语言设为 English。点右上角「使用此页面」，在助手里输入下面这句话。

> 点一下搜索框，输入 Varenna，再点击 Search

核对橙色标记，逐步确认。若能看到「连续执行后续离线步骤」，也可以先勾选，再确认第一步。

<details>
<summary>展开查看实际搜索过程</summary>

![识别维基百科搜索框，输入 Varenna，点击 Search 并显示结果](assets/web-demo.gif)

画面来自两次相同的实际搜索，缩短了等待时间。[素材来源](#项目与素材)

</details>

「新建网页」使用独立的浏览窗口，关闭后会清除这次登录状态。要使用原来的 Chrome、Edge、Safari 或已登录的桌面系统，点「选择已有窗口」。请先还原最小化的窗口。Mac 首次使用时需要允许录屏和辅助功能，Windows 只能操作权限级别相容的窗口。

| 说出来或直接输入 | 效果 |
| --- | --- |
| `查找下载` | 预览文字位置，确认后在屏幕上标出 |
| `点击 #3` | 按编号预览点击目标 |
| `向下滚动两次` | 分两步向下滚动 |
| `往下滑一点`、`再往上翻一页` | 小幅滚动或翻动约一页，实际距离取决于应用 |
| `帮我搜一下科莫湖` | 在页面搜索框里填词，等你确认后才按回车 |
| `点一下搜索框，输入科莫湖，再按回车` | 填写后停下，等你确认是否按回车 |
| `切到行程表，查找出发时间，再切回上一个窗口` | 切换时由你选定窗口，每次都重新读取画面 |
| `点击目的地，然后输入京都，再点击搜索` | 找到输入框、填入文字，再定位搜索按钮 |
| `Fill Destination with Kyoto, then click Search` | 在英文界面完成相同操作 |

切换窗口时，用标题里的一段文字就能筛选。刚打开或还原的窗口没出现时，点右上角「刷新窗口列表」，筛选词和当前任务都会保留。即使只匹配到一个窗口，也要点选后才切换。在普通输入框里可以发出「按回车」「按 Tab」「按向下键」等指令，每次按键都要单独确认。

没有文字的图标，可以直接在预览图里点选。打开「文字和控件」能按名称和编号筛选。遇到同名按钮，可以从候选项里选一个，先看它在画面上的位置。要输入的文字本身包含指令时，用引号括起来，例如 `输入「等通知，再点击保存」`。输入需要光标位于可编辑的非密码框中。能识别焦点所在的输入框时，助手会在输入或按键前再次核对。部分桌面软件提供的控件信息有限，请亲自核对光标位置。

### 在其他应用里使用

![悬浮窗显示已在 Chrome 的维基百科搜索框中输入 Varenna](assets/float-zh.png)

*应用实拍。测试使用模拟语音识别片段，文字由应用实际填入 Chrome。*

- **悬浮窗**　选好窗口后，用 Mac 的 **Shift + Command + 空格** 或 Windows 的 **Ctrl + Shift + 空格** 唤出指令条。在「设置 → 操作习惯」里可以更换快捷键、外观和连续操作间隔，也可以让光标在操作后回到指令框。
- **实时预览**　点「跟随」，在主界面或悬浮窗里就能看到所选窗口的变化。打字和听写时画面也会更新。点「暂停」或提交指令后，应用会重新识别当前画面，供你核对。实时画面只留在本机。
- **屏幕标注**　点画笔可以临时画箭头、方框、手写或加文字，按 `Esc` 退出。
- **边说边做**　选择窗口，点「边说边做 → 开始操控」，试着说「点一下搜索框，输入科莫湖，再按回车」。会话最长 90 秒。你还在说后半句时，助手就可以指向、滚动、聚焦唯一的搜索框，或在刚选中的空搜索框里填一次简短关键词。网站可能在输入时就请求搜索建议。其他点击、输入和按键会停下等你核对。
- **改口**　操控中说「不对，向上滚动」，尚未执行的步骤会取消。也可以直接在指令框输入新要求。无法识别的口语会留作草稿，使用模型前仍需核对。
- **本机听写**　点麦克风说一条指令。在静止的画面上听写离线指令时，虚线会提前标出可能的目标。核对文字后按回车。也可以选最长 90 秒的连续听写，依次预览离线指令。说「停止」可取消，点击确认会结束收音。需允许麦克风并安装系统支持的本地语音包。
- **停止**　语音操控时可说「停止」。执行中可在一秒内连按两次 `Esc`，按键仍会传给前台应用。全局停止快捷键可用时，Mac 按 **Shift + Command + .**，Windows 按 **Ctrl + Shift + .**。在助手内也可按 `Esc` 取消待执行操作。已经发出的点击或输入无法靠停止撤回。

一条离线指令最多八步，每一步都重新获取画面。只有全局停止快捷键可用时，主窗口才提供连续执行。可连续执行的范围包括指向、滚动、点击后的短文本输入，以及名称完全匹配的搜索、下一页等少数控件。移动鼠标或打字可在下一个自动步骤前暂停。需要确认下一步时，如果你没有接管，助手会回到前台。请先核对操作环境，按钮的名称无法保证点击结果。

## 接入模型

1. 打开「设置 → 模型服务」，选服务商，核对 API 地址，按需填写密钥。
2. 点「读取列表」，搜索并选择对话模型。这一步只请求模型清单，不发送屏幕内容。服务商不提供清单时，可以手填模型或推理接入点 ID。
3. 点「保存并测试」，应用会发送一条简短的测试消息。选好窗口后，把「离线指令」切换为「文字」或「图像」，每次发送前都能检查内容。

| 类型 | 服务预设 |
| --- | --- |
| 国内 | DeepSeek、通义千问、豆包、智谱 GLM、Kimi、MiniMax、腾讯混元、百度千帆、硅基流动 |
| 海外 | OpenAI、Anthropic Claude、Google Gemini、Mistral、OpenRouter |
| 本地与自定义 | Ollama、LM Studio、兼容 OpenAI Chat Completions 的服务 |

想让模型接着看下一页，可以试试「请帮我找到明天的船票，再看一下发船时间」。把「明天的船票」换成实际按钮的名字。在发送预览里勾选后续处理选项，核对标记并确认点击，等页面更新后再检查回答。

本地小模型建议先试「文字」模式，直接写出要操作的控件名。例如安装了 [Qwen3.5 27B](https://ollama.com/library/qwen3.5:27b) 的 Ollama 用户可从列表选 `qwen3.5:27b`。模型文件需另外下载，名称以本机列表为准。明确指令的最后一步执行后，应用会直接对比前后画面，显示新出现的文字。复杂任务仍可能选错目标。

使用 Ollama（`http://127.0.0.1:11434/v1`）或 LM Studio（`http://127.0.0.1:1234/v1`）时，先启动本地服务，再选择实际加载的模型。外部接口需要 HTTPS。模型可用性取决于账号和地区，图像模式需要视觉模型。项目不提供共享密钥或推理额度。

升级会保留已保存的地址和模型。要换用新版预设，如[腾讯混元 TokenHub](https://cloud.tencent.com/document/product/1823/130078) 或支持识图的 [DeepSeek Flash](https://api-docs.deepseek.com/guides/vision/)，请选择对应服务，点「恢复默认值」，核对地址、模型和密钥后再保存。

知道按钮名称时，直接用离线指令，例如「点击搜索」。只知道颜色或外观时，可切换到图像模式，试试「点击蓝色按钮」。模型可能认错位置，确认前请核对橙色标记。

## 哪些内容会发出去

| 模式 | 发给所选模型的内容 |
| --- | --- |
| 离线指令 | 不向模型发送内容 |
| 文字 | 指令、已勾选的文字、控件类型及编号 |
| 图像 | 指令、全部识别结果、完整预览图 |

模型请求还包含操作格式说明和你填写的个人偏好。点「继续刚才的任务」会带上此前的操作类型和当前画面信息。**模型建议的动作每一步都要你确认。** 程序会在执行前再检查一次窗口和位置，仍有可能漏掉变化。

默认每次发送前都要核对。勾选连续处理后，云端和自定义接口也只会自动打开下一次预览。使用本机回环地址的 Ollama 或 LM Studio 时，可单独授权本次任务在确认动作后读取新画面，最多请求八次。服务地址、模型、模式或窗口标识及名称变化时要重新授权。排除过文字时不能启用这项授权。本机推理服务可能自行联网，请先核对服务设置。

密钥在本机通过 Electron safeStorage 加密保存，修改服务地址会清除旧密钥。个人偏好以明文保存在本机。「最近的指令」只在本次会话内保留，跳过文本输入和模型请求，清除会话或退出即可清空。应用不设统计埋点，不保存截图历史。网页本身仍会正常访问网络。

请在发送前检查内容。内置浏览器提取控件名称时跳过输入框的值，**截图和桌面文字识别仍可能包含画面上的个人信息**。密码、敏感资料、付款和最终提交请亲自处理。

### 当前限制

应用一次操作一个选定窗口。预览的流畅度取决于设备和窗口内容。语音操控依赖系统的本地识别和全局停止快捷键，受语言包、环境噪音和系统调度影响。实时音视频不会传给模型。跨应用操作需要你选择下一个窗口。文字识别可能遗漏受保护窗口、特殊字体和图标。预览超过两分钟需要刷新。内置浏览器支持 HTTPS 和本机回环开发地址。遇到下载、弹窗、复杂画布、跨域内嵌页面或特殊登录流程，建议使用自己的浏览器。

## 从源码运行

准备 Node.js 24 和 npm。Mac 需要 Xcode 命令行工具，Windows 需要 .NET 10 SDK。

```sh
git clone https://github.com/topchen2025/open-skydive.git
cd open-skydive
npm ci
npm test
npm start
```

`npm run test:desktop` 启动桌面界面和本机测试网站。`npm run package` 在 `artifacts/` 中生成安装包。构建原生组件后，Windows 可运行 `node tests/windows.cjs` 验证独立桌面表单和 Chrome。Mac 可运行 `node tests/mac-browser.cjs`，使用临时 Chrome 窗口测试，需要自动化、录屏和辅助功能权限。`node tests/mac-native.cjs` 在临时 Mac 应用里用六步指令操作原生控件和内嵌网页，还会检查按钮被遮挡后能否中止点击。[手动构建工作流](.github/workflows/build.yml) 在发布前验证两个系统，在全新的 Windows 构建机上安装生成的 EXE，再通过 `tests/installed.cjs` 实测 Chrome 实时预览、表单输入和两个窗口间的切换。测试注入的是模拟语音识别片段，未使用麦克风。

欢迎通过 [Issues](https://github.com/topchen2025/open-skydive/issues/new) 反馈，写明应用版本、系统版本、最短复现步骤和预期结果。涉及模型时请附上服务商及模型名称，隐去密钥、私人内容和身份信息。

## 项目与素材

本项目采用 [MIT 许可](LICENSE)，灵感来自 [Skydive](https://learn.chatgpt.com/docs/features/skydive)，独立开发，与 OpenAI 无隶属关系。使用 Electron、Apple Vision、Windows UI Automation 和 [Tesseract.js](https://github.com/naptha/tesseract.js)。

旅行示例采用 CC0 照片，包括 [DD991 拍摄的瓦伦纳](https://commons.wikimedia.org/wiki/File:Varenna_20260811.jpg) 和 Oursana 拍摄的[小船](https://commons.wikimedia.org/wiki/File:Lake_Como_in_Varenna_2016_6.jpg)与[湖面](https://commons.wikimedia.org/wiki/File:Lake_Como_in_Varenna_2016_7.jpg)。

悬浮窗截图展示了 [维基百科首页](https://www.wikipedia.org/)。搜索动图引用了[维基百科贡献者](https://en.wikipedia.org/w/index.php?title=Varenna&action=history)编写的 [Varenna](https://en.wikipedia.org/wiki/Varenna) 条目、[AronMSzabo 拍摄的圣乔治广场](https://commons.wikimedia.org/wiki/File:Piazza_San_Giorgio,_Varenna,_Italia.jpg)和 DD991 的照片。悬浮窗截图和动图按 [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) 分享。[地图由 TUBS 制作](https://commons.wikimedia.org/wiki/File:Italy_provincial_location_map_2016.svg)，采用 [CC BY-SA 3.0 DE](https://creativecommons.org/licenses/by-sa/3.0/de/)。维基媒体商标归相应权利人所有。
