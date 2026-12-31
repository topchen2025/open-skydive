<div align="center">
  <img src="assets/icon.png" width="80" alt="">
  <h1>Open Skydive</h1>
  <p><b>Tell your computer what to click. See where it will land.</b></p>
  <p>Voice and text control for websites and desktop windows on macOS and Windows.</p>
  <p><a href="https://github.com/topchen2025/open-skydive/releases/latest"><b>Download</b></a> · <a href="README.zh-CN.md">简体中文</a> · <a href="#choose-a-model">Models</a> · <a href="#build-from-source">Build</a> · <a href="LICENSE">MIT</a></p>
</div>

![A highlighted Save trip button in the offline travel planner, waiting for confirmation](assets/demo.png)

**Already signed in to a website or desktop app?** Choose **Use an open window**. Keep your usual browser, your account and your current tab. No API key or extension is required for local commands.

Try `Click Save trip` in the built-in demo. Then open a real website and say `Find Downloads`. Open Skydive marks the target before you decide whether to act.

- **No account required.** Find text, click, scroll and enter a line of text offline. The demo needs no permissions.
- **Use a text-only model on a visual interface.** Send a short list of numbered labels instead of a screenshot. Untick sensitive lines before sending.
- **Use your own model.** Connect a cloud API, Ollama, LM Studio or another OpenAI-compatible endpoint.
- **One step per confirmation.** Check the highlighted control or exact draft. Clicks and typing wait for your approval. Press `Esc` in the assistant to cancel a pending step.

## Install

Download the [desktop preview](https://github.com/topchen2025/open-skydive/releases) for your computer. Compare the downloaded file with `SHA256SUMS` on the release page.

| System | File | Setup |
| --- | --- | --- |
| Windows 11 x64 | `win-x64.exe` | Run the per-user installer. It includes the native runtime and English / Simplified Chinese OCR. |
| Mac with Apple silicon, macOS 14+ | `mac-arm64.dmg` | Open the disk image and drag Open Skydive to Applications. |
| Intel Mac, macOS 14+ | `mac-x64.dmg` | Use the Intel disk image. |

Preview builds use ad-hoc signing on macOS without Apple notarization. The Windows installer is unsigned. Your OS may show a warning or block launch. You can [build from source](#build-from-source) if you prefer. No service or SDK is required for the installed app.

## Three ways to try it

**1. Demo.** Choose **Try it** to save the sample trip. Enter `Type Book the ferry`, preview the draft, then confirm. The refresh button resets the sample.

**2. New website.** Choose the globe, open an HTTPS address, then choose **Use this page**. Try `Click Downloads` or `Find Search`. After clicking a text field, wait for the new preview and use `Type Kyoto`. Use **Use this page** again after navigation. This isolated browser reads visible labels, links and headings directly, without desktop screen recording. It starts with a separate browsing session and clears it on close.

**3. Already signed in?** Choose **Use an open window** at the top. Select the visible system or browser window you use every day. Leave your regular Chrome, Edge or Safari tab open. No extension or second login is needed. The app takes one local snapshot and updates the preview after each confirmed action. If an icon has no label, click its position in the preview, check the pointer and confirm. Use the frame icon to reveal numbers. If two controls have the same name, type `Click #4`. On macOS grant Screen Recording for window capture and Accessibility for control when prompted. Windows cannot control higher-privilege apps.

| English | 中文 | Result |
| --- | --- | --- |
| `Find Settings` | `查找 设置` | Mark a text target |
| `Click #3` | `点击 #3` | Review a click |
| `Scroll down` | `向下滚动` | Scroll one step |
| `Type See you at six` | `输入 六点见` | Insert one line into the focused field |

Bring the assistant forward with **Shift + Command + Space** on Mac or **Ctrl + Shift + Space** on Windows if the shortcut is available. The mic transcribes a short command locally using an installed system speech language. Review the transcript and press Enter. Keyboard input works without a microphone.

## Choose a model

Open the gear, select a provider, check the endpoint and model ID, and choose **Save & test**. The test sends a short message without a screenshot. Select a real window or website, then change **On device** to **Text** or **Image**. Review and send each request individually.

| Connection | Included presets |
| --- | --- |
| Chinese providers | DeepSeek, Qwen, Doubao, GLM, Kimi, MiniMax, Tencent Hunyuan, Baidu ERNIE, SiliconFlow |
| International providers | OpenAI, Anthropic Claude, Google Gemini, Mistral, OpenRouter |
| Local and custom | Ollama, LM Studio, OpenAI-compatible Chat Completions |

Model IDs are editable starting points. Use the model or deployment ID enabled for your account and region. Text mode works without image support. Image mode requires a vision-capable model. Provider billing, output quality and availability vary. This project includes no API keys or hosted inference.

For local inference, start your local server, select Ollama (`http://127.0.0.1:11434/v1`) or LM Studio (`http://127.0.0.1:1234/v1`), and use the exact name of a loaded model. External endpoints require HTTPS.

## What leaves your device?

| Mode | Data sent to your chosen model |
| --- | --- |
| On device | Nothing |
| Text | Instruction, selected label IDs and text, plus the action format |
| Image | Instruction, visible labels and the complete preview image, plus the action format |

Websites still make their own network requests. Model requests go directly to the configured endpoint. The app uses Electron safeStorage for API keys. Changing an endpoint clears the previous key. No analytics, hosted proxy, background screen stream or saved screenshot history. The selected window may contain personal information. Inspect each request and avoid sending confidential content.

The model proposes a single answer, point, click, scroll or draft. The main process checks the proposal and keeps the execution ticket. The browser rechecks the page and target. Desktop actions also compare a fresh snapshot. These checks can miss changes. Confirming a click can still submit a form or make a purchase. Stop before sensitive actions and handle them yourself.

### Current limits

- Foreground, step-by-step assistance. No autonomous background control, continuous listening or automatic form submission.
- The built-in browser supports ordinary HTTPS sites and loopback development servers. Cross-origin frames, complex canvas interfaces, downloads, pop-ups and some sign-in flows may need your regular browser. Browser labels exclude input values. **Image mode can include anything visible.**
- Desktop OCR may miss icons, protected windows or stylized text. Restore minimized windows. If a preview expires after two minutes, refresh it. Native typing depends on the target app exposing a compatible editable field.
- Speech needs system language support and microphone permission. On Mac it also requires on-device speech recognition. Language, desktop app and model combinations vary.

## Build from source

Use Node.js 24 and npm, plus Xcode Command Line Tools on macOS or the .NET 10 SDK on Windows. Run these commands on the target OS.

```sh
git clone https://github.com/topchen2025/open-skydive.git
cd open-skydive
npm ci
npm test
npm start
```

`npm run test:desktop` launches the Electron UI and a local test website. `npm run package` produces installers in `artifacts/`. On Windows, run `node tests/windows.cjs` after the native build to exercise a separate test window. To check typing in an existing browser on Mac, run `node tests/mac-browser.cjs` after the native build. This optional test opens a separate Chrome window on a local page and needs macOS Automation, Screen Recording and Accessibility permissions. The [manual build workflow](.github/workflows/build.yml) checks both systems and can publish versioned installers.

Contributions are welcome. A useful [issue](https://github.com/topchen2025/open-skydive/issues/new) includes OS version, app version, provider and model, and the smallest reproducible example. Remove private data and never attach keys.

Independent MIT project inspired by [Skydive](https://learn.chatgpt.com/docs/features/skydive). No affiliation with OpenAI. The app uses Electron, Apple Vision, Windows UI Automation and [Tesseract.js](https://github.com/naptha/tesseract.js). The original demo illustration and interface are included in this repository.
