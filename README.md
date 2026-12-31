<div align="center">
  <img src="assets/icon.png" width="72" alt="">
  <h1>Open Skydive</h1>
  <p>Click, type and scroll by voice or text in the windows you already have open.</p>
  <p><a href="README.zh-CN.md">简体中文</a> · <a href="#download">Download</a> · <a href="assets/web-demo.gif">See a web search</a> · <a href="#choose-a-model">Models</a> · <a href="LICENSE">MIT</a></p>
</div>

![An orange pointer marks Save trip in the travel planner. The task panel shows the next two steps.](assets/demo.png)

**Already signed in?** Choose **Use an open window** and select your browser or desktop app. Open Skydive works in that window. Your tabs stay where they are. Local commands need no extension, API key or second login.

## Download

| Open Skydive 0.3.1 | Install |
| --- | --- |
| [Windows 11 · x64](https://github.com/topchen2025/open-skydive/releases/download/v0.3.1/Open-Skydive-0.3.1-win-x64.exe) | Run the per-user installer. Includes the native runtime and English and Simplified Chinese OCR. |
| [Mac · Apple silicon](https://github.com/topchen2025/open-skydive/releases/download/v0.3.1/Open-Skydive-0.3.1-mac-arm64.dmg) | macOS 14 or later. Open the disk image, then drag Open Skydive to Applications. |
| [Mac · Intel](https://github.com/topchen2025/open-skydive/releases/download/v0.3.1/Open-Skydive-0.3.1-mac-x64.dmg) | macOS 14 or later. Use the Intel disk image. |

These are preview builds. Windows installers are unsigned. Mac builds are ad-hoc signed and have no Apple notarization. Your OS may warn or block launch. Check [SHA256SUMS on the release page](https://github.com/topchen2025/open-skydive/releases/tag/v0.3.1) or [build from source](#build-from-source).

## Try it

The first screen is a working offline demo. Click **Run demo** to save Lake Como and add a ferry reminder. Refresh to reset the sample. The demo needs no desktop permissions.

For a real search, choose **New browser**, enter `wikipedia.org` and select **Use this page**. With the search language set to English, try this command.

> Click the search box, type Varenna, click Search

Check the orange marker and confirm each step. If **Run the remaining local steps together** is available, tick it before the first confirmation to try the full sequence.

<details>
<summary>Watch the search from the application</summary>

![Open Skydive locates the search field on Wikipedia, enters Varenna and opens the article](assets/web-demo.gif)

Captured from two runs of the same search, with waits shortened. [Media credits](#credits).

</details>

The new browser uses a separate session that clears when you close its window. For your existing Chrome, Edge, Safari or desktop session, choose **Use an open window**. On Mac, allow Screen Recording for capture and Accessibility for control when prompted. Windows can only control apps running at a compatible privilege level. Keep the target visible and restore any minimized window.

| Say or type | What happens |
| --- | --- |
| `Find Downloads` | Preview a target, then show it on screen |
| `Click #3` | Preview a click by target number |
| `Scroll down 2 times` | Preview two scrolls |
| `Fill Destination with Kyoto, then click Search` | Locate the field, enter text, then find the button again |
| `点击目的地，然后输入京都，再点击搜索` | Run the same task in a Chinese interface |

Click an unlabeled icon directly in the preview to mark it. Open **Text and controls** to filter the detected labels or pick between similar buttons. Use quotes around text that contains commands, such as `Type “Wait, then click Save”`. Typing requires a focused, editable, non-password field.

### While you work

![The floating command bar showing a live preview of Wikipedia in a separate Chrome window](assets/float.png)

- **Float** turns the app into a compact command bar. With a window selected, use **Shift + Command + Space** on Mac or **Ctrl + Shift + Space** on Windows to bring it up. Change the shortcut, appearance and pace in **Settings → Controls**.
- **Live** shows your selected window in the main view or the floating bar, even while you type or dictate. Choose **Pause** or submit a command to capture a fresh still for review. Live video stays on your device.
- **Annotate** opens a temporary overlay for drawing arrows, boxes or notes. Press `Esc` to close it.
- **Voice** uses an installed system recognizer. Press the mic and start speaking. On a still image, a dashed outline previews a matching target as you dictate a local command. Check the transcript before you continue. An optional session of up to 90 seconds can preview successive local commands. Say “stop” to cancel. Confirmation ends the session. Speech availability depends on the system language pack, local recognition support and microphone permission.
- **Stop** with **Shift + Command + .** on Mac or **Ctrl + Shift + .** on Windows when shown. In the assistant, `Esc` cancels a pending step. Stopping cannot undo input already sent.

A local task can have up to eight steps. Each step starts from a fresh view. Running steps together is optional and requires the global stop shortcut. It is limited to pointing, scrolling, short text after a click and exact matches for a small set of controls such as Search or Next page. Move the mouse or type to pause before the next automatic step. When a step needs review, the assistant comes forward if you have left the keyboard and mouse alone. Check the context first. A click can submit a form, and a button name alone cannot guarantee the outcome.

## Choose a model

1. Open **Settings → Models**. Pick a provider, check its API address and enter a key if needed.
2. Choose **List models** to search for a chat model. This requests the model list without sending anything from your screen. If your provider doesn't offer a list, enter a model or deployment ID by hand.
3. Choose **Save & test** to send a short test message. Pick a window, then switch **Offline** to **Text** or **Image**. You can review each request before sending it.

| Presets | Services |
| --- | --- |
| China | DeepSeek, Qwen, Doubao, GLM, Kimi, MiniMax, Tencent Hunyuan, Baidu ERNIE, SiliconFlow |
| International | OpenAI, Anthropic Claude, Google Gemini, Mistral, OpenRouter |
| Local and custom | Ollama, LM Studio, OpenAI-compatible Chat Completions |

For Ollama (`http://127.0.0.1:11434/v1`) or LM Studio (`http://127.0.0.1:1234/v1`), start the server and choose a loaded model. External endpoints require HTTPS. Availability depends on your account and region. Image mode requires vision support. No API keys or inference credits are included.

Updates keep your saved endpoints and models. To switch to a new preset such as [Tencent TokenHub](https://cloud.tencent.com/document/product/1823/130078) or [DeepSeek Flash with vision](https://api-docs.deepseek.com/guides/vision/), select the provider and choose **Reset fields**. Check the address, model and key before saving.

When you know a label, try an offline command like `Click Search`. If you only know what the control looks like, use Image mode and try `Click the blue button`. Models can pick the wrong control. Check the orange marker before confirming.

## What leaves the computer?

| Mode | Sent to your configured model |
| --- | --- |
| Offline | Nothing |
| Text | Your instruction and the checked text, roles and IDs |
| Image | Your instruction, all detected labels and the entire preview image |

Model requests include the action format and any personal instructions you set. **Continue the same task** includes the types of earlier actions and a fresh view. You review each request and confirm each proposed action. The model can answer, point, click, scroll or propose a line of text. It cannot run scripts. The app checks the current page or window again before acting. Checks can miss changes.

API keys use Electron safeStorage. Changing the endpoint clears the old key. Personal instructions are saved as plain text on this computer. Recent commands stay in memory until you clear the session or quit. Text entry and model requests are excluded from recents. The app has no analytics or screenshot history. Websites make their own network requests.

Screen recognition can include personal data. Inspect every request before sending it. The built-in browser skips input values when collecting labels, but **screenshots and desktop OCR can include anything visible**. Handle passwords, sensitive records, payments and final submissions yourself.

### Current limits

Open Skydive controls one selected window at a time. Live preview speed depends on the device and window contents. Models receive only what you approve for each request. Actions wait for review, and unattended work across apps is unsupported. OCR may miss protected windows, stylized text or icons. A preview expires after two minutes. The built-in browser supports HTTPS and loopback development addresses. For pop-ups, downloads, cross-origin frames, complex canvases or sign-in flows, try your usual browser.

## Build from source

Use Node.js 24 and npm, plus Xcode Command Line Tools on Mac or the .NET 10 SDK on Windows.

```sh
git clone https://github.com/topchen2025/open-skydive.git
cd open-skydive
npm ci
npm test
npm start
```

`npm run test:desktop` launches the UI and a local website. `npm run package` writes installers to `artifacts/`. After the native build, `node tests/windows.cjs` checks a Windows desktop form and Chrome. The optional `node tests/mac-browser.cjs` opens a temporary Chrome window and needs Automation, Screen Recording and Accessibility permissions. `node tests/mac-native.cjs` runs a six-step task in a temporary Mac app that combines native controls and a WebKit form. It also checks that a changed window stops a click. The [manual build workflow](.github/workflows/build.yml) tests both systems, installs the built EXE on a fresh Windows runner and runs `tests/installed.cjs` to check Chrome's live preview and form entry before publishing.

To [report a problem](https://github.com/topchen2025/open-skydive/issues/new), include the app version, OS, steps and expected result. For a model issue, include the provider and model ID. Remove keys, private text and identifying screenshots.

## Credits

Independent [MIT](LICENSE) project inspired by [Skydive](https://learn.chatgpt.com/docs/features/skydive), with no affiliation to OpenAI. Built with Electron, Apple Vision, Windows UI Automation and [Tesseract.js](https://github.com/naptha/tesseract.js).

The travel demo uses CC0 photos of [Varenna by DD991](https://commons.wikimedia.org/wiki/File:Varenna_20260811.jpg) and [boats](https://commons.wikimedia.org/wiki/File:Lake_Como_in_Varenna_2016_6.jpg) and [Lake Como](https://commons.wikimedia.org/wiki/File:Lake_Como_in_Varenna_2016_7.jpg) by Oursana.

The floating bar screenshot shows the [Wikipedia portal](https://www.wikipedia.org/). The search GIF includes [Varenna](https://en.wikipedia.org/wiki/Varenna) by [Wikipedia contributors](https://en.wikipedia.org/w/index.php?title=Varenna&action=history), [Piazza San Giorgio by AronMSzabo](https://commons.wikimedia.org/wiki/File:Piazza_San_Giorgio,_Varenna,_Italia.jpg) and the CC0 photo by DD991. The floating bar screenshot and recording are shared under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). [Map by TUBS](https://commons.wikimedia.org/wiki/File:Italy_provincial_location_map_2016.svg), [CC BY-SA 3.0 DE](https://creativecommons.org/licenses/by-sa/3.0/de/). Wikimedia marks belong to their owners.
