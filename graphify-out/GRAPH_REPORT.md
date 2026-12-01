# Graph Report - pragma  (2026-12-02)

## Corpus Check
- 137 files · ~123,944 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: (none) 3, .nsh 2, .plist 1)

## Summary
- 1653 nodes · 4280 edges · 87 communities (74 shown, 13 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 194 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `153a7098`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- manager.test.ts
- Pragma
- importers.ts
- t
- main/index.ts
- bridge.ts
- audio/loopback.ts
- Overlay.tsx
- audio.ts
- types.ts
- App.tsx
- preflight.ts
- SessionManager
- vitest
- errors.ts
- diagnostics.ts
- detector.ts
- Db
- AsrManager
- QuestionCoordinator
- Overlay.tsx
- i18n.test.ts
- redact.ts
- audio-fallback.test.ts
- errors.ts
- makePdf
- check
- with
- mac-media.test.ts
- .request
- with
- asr-manager.test.ts
- runner.ts
- db.ts
- PreserveSig
- tk
- whisper.ts
- settle.ts
- compilerOptions
- package.json
- windows.ts
- mac
- assets.ts
- prompt.ts
- lockdown.test.ts
- build
- devDependencies
- png.ts
- bitmapFontPdf
- api.ts
- session/manager.ts
- whisper-spawn.test.ts
- stream
- QuestionEvent
- Onboarding.tsx
- Picker.tsx
- scripts
- core.test.ts
- settings.ts
- vad.test.ts
- importers.ts
- nsis
- capture.ts
- shared/loopback.ts
- i18n/index.ts
- gemini.test.ts
- silero.ts
- .answerNow
- Vad
- BudgetManager
- electron
- electron.vite.config.ts
- electronFuses
- win
- db.ts
- tk
- build.d.ts
- Child
- WhisperSidecar
- Bridge
- build-loopback.cjs
- scanProjectDir
- SystemAudioMessage
- after-pack.cjs
- qaData.ts
- deps
- ImportChild

## God Nodes (most connected - your core abstractions)
1. `t()` - 157 edges
2. `SessionManager` - 62 edges
3. `registerIpc()` - 50 edges
4. `vitest` - 42 edges
5. `Db` - 41 edges
6. `QuestionCoordinator` - 35 edges
7. `AsrManager` - 34 edges
8. `tk()` - 34 edges
9. `Source` - 28 edges
10. `Settings` - 25 edges

## Surprising Connections (you probably didn't know these)
- `setup()` --calls--> `AsrManager`  [EXTRACTED]
  tests/asr-manager.test.ts → src/main/asr/manager.ts
- `manager()` --calls--> `AsrManager`  [EXTRACTED]
  tests/whisper-spawn.test.ts → src/main/asr/manager.ts
- `importDoc()` --indirect_call--> `extract()`  [INFERRED]
  tests/helpers/import.ts → src/main/context/extract.ts
- `adapter()` --calls--> `createAdapter()`  [EXTRACTED]
  tests/providers.test.ts → src/main/providers/factory.ts
- `ask()` --calls--> `runStream()`  [EXTRACTED]
  tests/gemini.test.ts → src/main/providers/runner.ts

## Import Cycles
- None detected.

## Communities (87 total, 13 thin omitted)

### Community 0 - "manager.test.ts"
Cohesion: 0.14
Nodes (13): ChatRequest, cutShort(), FakeAdapter, heard(), live(), presses(), quiet(), setup() (+5 more)

### Community 1 - "Pragma"
Cohesion: 0.18
Nodes (10): Pragma, Встановлення, Гарячі клавіші (за замовчуванням), Крок 1. Додайте API-ключ або локальну модель, Крок 2. Налаштуйте предмет (Профіль), Крок 3. Завантажте локальне розпізнавання мовлення, Крок 4 (за бажанням). Підключіть Telegram-пульт, Локальна розробка та збірка (+2 more)

### Community 2 - "importers.ts"
Cohesion: 0.11
Nodes (20): docxText(), extract(), ExtractFailure, ExtractJob, ExtractResult, OLE, pdfPages(), reasonOf() (+12 more)

### Community 3 - "t"
Cohesion: 0.10
Nodes (38): StepAudio(), StepConsent(), StepLang(), ProfilePage(), reindexDir(), AsrLangOptions(), AudioTab(), DeviceSettings() (+30 more)

### Community 4 - "main/index.ts"
Cohesion: 0.09
Nodes (50): afterStart(), applyProtection(), applySettings(), applyWindowProtection(), asrConfig(), beginRegion(), broadcast(), captureAndAnswerWithScreen() (+42 more)

### Community 5 - "bridge.ts"
Cohesion: 0.09
Nodes (22): BTN_ANSWER, BTN_MODEL, BTN_PAUSE, BTN_PROFILE, BTN_RESUME, BTN_SCREEN, BTN_STATUS, BTN_STOP (+14 more)

### Community 6 - "audio/loopback.ts"
Cohesion: 0.18
Nodes (10): decodeConsole(), exec, LoopbackError, NativeLoopback, OEM_LABELS, oemCodePage(), scrubPaths(), PlaybackDevice (+2 more)

### Community 7 - "Overlay.tsx"
Cohesion: 0.15
Nodes (18): react, History(), Live(), Prov(), Meter(), blanksBefore(), bold(), codeSpans() (+10 more)

### Community 8 - "audio.ts"
Cohesion: 0.09
Nodes (25): AudioCapture, CancelledError, CaptureOptions, Channel, CUT_LIMIT_MS, CUT_PAUSE_FRAMES, Ended, HANGOVER_FRAMES (+17 more)

### Community 9 - "types.ts"
Cohesion: 0.11
Nodes (18): ActiveQuestion, AnswerStatus, AnswerStyle, AsrInstallResult, AsrPreflightIssue, ComponentState, Consent, ConvState (+10 more)

### Community 10 - "App.tsx"
Cohesion: 0.25
Nodes (9): TelegramDeps, App(), Page, km, useAsrFeed(), useFeed(), useSettingsFeed(), useSnapshot() (+1 more)

### Community 11 - "preflight.ts"
Cohesion: 0.15
Nodes (14): canBindLoopback(), checkEnvironment(), checkServer(), CheckState, cpuFeatures(), MSG, parseCpuProbe(), PreflightDeps (+6 more)

### Community 12 - "SessionManager"
Cohesion: 0.12
Nodes (4): SessionManager, ComponentStatus, StatusMsg, TranscriptSegment

### Community 13 - "vitest"
Cohesion: 0.09
Nodes (18): vitest, opts, ROOT, extractText(), importDoc(), { build, productName }, { manifest, installedFiles }, nsh (+10 more)

### Community 14 - "errors.ts"
Cohesion: 0.20
Nodes (12): RFC-9110, ProviderError, mapError(), appError(), extractMessage(), fromHttp(), MESSAGES, rejectsGoogleKey() (+4 more)

### Community 15 - "diagnostics.ts"
Cohesion: 0.13
Nodes (14): DiagDeps, ROLE_LABEL, runDiagnostics(), BlockedListener, checkEndpoint(), isLoopbackUrl(), NetGuard, UrlCheck (+6 more)

### Community 16 - "detector.ts"
Cohesion: 0.09
Nodes (33): askBehindPleasantry(), askBesideCourtesy(), askBesidePlainCourtesy(), asks(), CALLED, Classification, classify(), CODING (+25 more)

### Community 19 - "QuestionCoordinator"
Cohesion: 0.17
Nodes (4): QuestionCoordinator, Candidate, QuestionTrigger, UtteranceKind

### Community 20 - "Overlay.tsx"
Cohesion: 0.13
Nodes (19): react-dom@^19.3.1, react-dom, emptySnapshot(), MAC_SYMBOLS, NAMED, pretty(), WIN_NAMES, bulletLines() (+11 more)

### Community 21 - "i18n.test.ts"
Cohesion: 0.24
Nodes (8): DICT, detectUiLang(), NOT_UI, ROOT, runsAtImport(), Scan, scan(), sources()

### Community 22 - "redact.ts"
Cohesion: 0.36
Nodes (6): EnvFacts, buildReport(), ReportInput, newIssueUrl(), REPO_URL, base

### Community 23 - "audio-fallback.test.ts"
Cohesion: 0.10
Nodes (17): EARLY_ENDS, HELPER_RESTARTS, STABLE_MS, createMediaStreamSource(), DEVICES, getDisplayMedia, HELPER_FAILURES, helperStart (+9 more)

### Community 24 - "errors.ts"
Cohesion: 0.15
Nodes (18): AdapterDeps, joinUrl(), ProviderAdapter, TestResult, AnthropicAdapter, rejectsParam(), createAdapter(), Thinking (+10 more)

### Community 25 - "makePdf"
Cohesion: 0.26
Nodes (8): makePdf(), objKey(), stream(), md5(), PAD, padPw(), PdfOptions, rc4()

### Community 26 - "check"
Cohesion: 0.09
Nodes (22): env, runs-on, steps, strategy, ELECTRON_SKIP_BINARY_DOWNLOAD, jobs, check, os (+14 more)

### Community 27 - "with"
Cohesion: 0.09
Nodes (21): runs-on, steps, timeout-minutes, jobs, build, name, on, workflow_dispatch (+13 more)

### Community 28 - "mac-media.test.ts"
Cohesion: 0.21
Nodes (7): MAC_AUDIO_HINT, MAC_MIC_HINT, MAC_SCREEN_HINT, MediaAccess, createMediaStreamSource(), electron, screens

### Community 30 - "with"
Cohesion: 0.07
Nodes (34): runs-on, steps, timeout-minutes, cancel-in-progress, group, GH_TOKEN, TAG, jobs (+26 more)

### Community 31 - "asr-manager.test.ts"
Cohesion: 0.10
Nodes (9): AsrManagerOptions, CFG, failing(), FakeSidecar, gate(), hangs(), isWarmup(), servers (+1 more)

### Community 32 - "runner.ts"
Cohesion: 0.12
Nodes (17): isRetryable(), estimateTokens(), RunCallbacks, RunOptions, RunResult, runStream(), tailPrefix(), ThinkFilter (+9 more)

### Community 33 - "db.ts"
Cohesion: 0.22
Nodes (7): Bm25Index, Chunk, extractLineNumbers(), retrieveKnowledge(), sliceLineWindow(), STOP, tokenize()

### Community 34 - "PreserveSig"
Cohesion: 0.05
Nodes (12): Loopback, DeviceUnavailableException, IAudioCaptureClient, IAudioClient, IMMDevice, IMMDeviceCollection, IMMDeviceEnumerator, IPropertyStore (+4 more)

### Community 35 - "tk"
Cohesion: 0.22
Nodes (4): CaptureController, outputSignature(), remoteError(), vadConfig()

### Community 36 - "whisper.ts"
Cohesion: 0.14
Nodes (21): AsrBackend, AsrConfig, LANGS, MAX_BACKLOG_MS, requestTimeoutMs(), applyVocabulary(), connectionLost(), encodeWav() (+13 more)

### Community 37 - "settle.ts"
Cohesion: 0.13
Nodes (10): AsrJob, CUT_ACK_MS, SETTLE_MS, SettleDeps, SpeechSettler, run(), within(), CutWhen (+2 more)

### Community 38 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, baseUrl, esModuleInterop, isolatedModules, jsx, lib, module, moduleResolution (+10 more)

### Community 39 - "package.json"
Cohesion: 0.14
Nodes (17): author, dependencies, @anthropic-ai/sdk@^1.3.0, mammoth@^1.13.0, pdfjs-dist@^6.5.438, tesseract.js@^7.0.0, description, license (+9 more)

### Community 40 - "windows.ts"
Cohesion: 0.15
Nodes (14): makeDashboard(), toTray(), DEFAULT_SETTINGS, createDashboard(), createOverlay(), createPicker(), defaultOverlayBounds(), load() (+6 more)

### Community 41 - "mac"
Cohesion: 0.12
Nodes (17): mac, NSAudioCaptureUsageDescription, NSMicrophoneUsageDescription, NSScreenCaptureUsageDescription, asarUnpack, category, entitlements, entitlementsInherit (+9 more)

### Community 42 - "assets.ts"
Cohesion: 0.13
Nodes (14): AsrAssets, BINARIES, findFile(), isExecutable(), MAC_BIN_DIRS, MAC_INSTALL_HINT, ModelAsset, MODELS (+6 more)

### Community 43 - "prompt.ts"
Cohesion: 0.14
Nodes (17): BUDGETS, buildPrompt(), BuiltPrompt, DEFENSE_PRESETS, detectLang(), fence(), FORMAT, LANG_NAME (+9 more)

### Community 44 - "lockdown.test.ts"
Cohesion: 0.19
Nodes (11): bypassProxyForLoopback(), DEBUG_SWITCHES, forbiddenSwitch(), ignoreDevServer(), LAUNCHER_SWITCHES, LockdownHost, released(), requireValidCertificates() (+3 more)

### Community 45 - "build"
Cohesion: 0.12
Nodes (15): build, afterPack, appId, asarUnpack, beforePack, directories, dmg, electronLanguages (+7 more)

### Community 46 - "devDependencies"
Cohesion: 0.12
Nodes (16): devDependencies, electron@45.1.0, electron-builder@^26.18.0, react@^19.3.1, @types/node@^24.19.2, @types/react@^19.3.0, @types/react-dom@^19.3.0, typescript@^5.9.3 (+8 more)

### Community 47 - "png.ts"
Cohesion: 0.22
Nodes (11): appIcon(), dmin(), chunk(), crc32(), CRC_TABLE, makeIco(), makePng(), Pixel (+3 more)

### Community 48 - "bitmapFontPdf"
Cohesion: 1.00
Nodes (3): bitmapFontPdf(), obj(), stream()

### Community 49 - "api.ts"
Cohesion: 0.14
Nodes (21): Ctx, MAC_ASR_OPTIONS, PANE_LABEL, WIN_ASR_OPTIONS, ROLE_LABEL, STARTER_MODELS, api, CaptureMsg (+13 more)

### Community 50 - "session/manager.ts"
Cohesion: 0.15
Nodes (18): AnswerBoard, CoordinatorOptions, Decision, DEFAULT_COORDINATOR, Joins, mergeKind(), Tracked, Utterance (+10 more)

### Community 51 - "whisper-spawn.test.ts"
Cohesion: 0.20
Nodes (6): dir, exe(), fake, live(), manager(), Proc

### Community 53 - "QuestionEvent"
Cohesion: 0.27
Nodes (4): PromptInput, ChatImage, QuestionEvent, ScreenTask

### Community 54 - "Onboarding.tsx"
Cohesion: 0.15
Nodes (10): Onboarding(), StepAsr(), StepModel(), StepProfile(), STEPS, StepTest(), AsrInstaller(), ModelSelect() (+2 more)

### Community 55 - "Picker.tsx"
Cohesion: 0.18
Nodes (9): PickerInit, barPos(), holePath(), LANGS, norm(), Picker(), move(), Rect (+1 more)

### Community 56 - "scripts"
Cohesion: 0.15
Nodes (13): scripts, build, dev, dist, dist:dir, dist:mac, dist:qa, icon (+5 more)

### Community 57 - "core.test.ts"
Cohesion: 0.11
Nodes (18): chunkText(), exportSession(), KIND, Row, ts(), handle(), log(), systemAudio (+10 more)

### Community 58 - "settings.ts"
Cohesion: 0.18
Nodes (9): deepMerge(), readJson(), SettingsStore, writeJson(), migrateAccelerator(), MODIFIER_ALIASES, normalizeAccelerator(), SHORTCUT_LABEL (+1 more)

### Community 59 - "vad.test.ts"
Cohesion: 0.30
Nodes (8): Utterance, VadConfig, live(), phrase(), feed(), run(), silence(), speech()

### Community 60 - "importers.ts"
Cohesion: 0.13
Nodes (15): CODE_EXTS, CODE_NAMES, Extract, failureText(), fromPages(), htmlToText(), IGNORE_DIRS, ImportedDocument (+7 more)

### Community 61 - "nsis"
Cohesion: 0.20
Nodes (10): nsis, allowToChangeInstallationDirectory, artifactName, createDesktopShortcut, deleteAppDataOnUninstall, include, oneClick, perMachine (+2 more)

### Community 62 - "capture.ts"
Cohesion: 0.14
Nodes (16): electron, lockDownSessions(), ensureMicrophone(), isMac(), mediaAccess(), openPrivacyPane(), PANES, screenSources() (+8 more)

### Community 63 - "shared/loopback.ts"
Cohesion: 0.16
Nodes (11): fallbackNotifier(), Sessions, tMsg(), DEVICE_LOST_NOTICE, LOOPBACK_REASON, SYSTEM_FALLBACK, SYSTEM_FALLBACK_NOTICE, fallback (+3 more)

### Community 64 - "i18n/index.ts"
Cohesion: 0.21
Nodes (12): Home(), KIND_LABEL, PRESET_LABEL, STYLE_LABEL, fmtDate(), Status(), COLUMN, LOCALE (+4 more)

### Community 65 - "gemini.test.ts"
Cohesion: 0.19
Nodes (7): GeminiAdapter, send(), thinkingOptions(), Sent, server(), ask(), fetch()

### Community 66 - "silero.ts"
Cohesion: 0.16
Nodes (5): onnxruntime-node@^1.31.1, onnxruntime-node, Ort, SileroGate, FetchFn

### Community 67 - ".answerNow"
Cohesion: 0.27
Nodes (3): proceed(), SpeechWait, SetupOpts

### Community 69 - "BudgetManager"
Cohesion: 0.19
Nodes (6): BudgetDecision, BudgetDeps, BudgetManager, dayKey(), BudgetLimits, ModelPrice

### Community 71 - "electron.vite.config.ts"
Cohesion: 0.33
Nodes (5): alias, electron-vite@^6.0.0, @vitejs/plugin-react@^6.1.2, electron-vite, @vitejs/plugin-react

### Community 72 - "electronFuses"
Cohesion: 0.33
Nodes (6): electronFuses, enableEmbeddedAsarIntegrityValidation, enableNodeCliInspectArguments, enableNodeOptionsEnvironmentVariable, onlyLoadAppFromAsar, runAsNode

### Community 73 - "win"
Cohesion: 0.33
Nodes (6): win, executableName, extraResources, files, icon, target

### Community 74 - "db.ts"
Cohesion: 0.22
Nodes (4): MIGRATIONS, Row, Profile, SessionSummary

### Community 75 - "tk"
Cohesion: 0.29
Nodes (9): ensureOverlay(), showOverlay(), toggleOverlay(), PresetInfo, PRESETS, msgStatus(), off(), tk() (+1 more)

### Community 78 - "WhisperSidecar"
Cohesion: 0.24
Nodes (4): diagnoseWhisperFailure(), freePort(), spawnFailure(), WhisperSidecar

### Community 80 - "build-loopback.cjs"
Cohesion: 0.25
Nodes (6): { join }, { readFileSync }, build(), { execFileSync }, { join }, { mkdirSync }

### Community 83 - "after-pack.cjs"
Cohesion: 0.33
Nodes (3): ADDED, { dirname, join }, { mkdirSync, readdirSync, writeFileSync }

### Community 84 - "qaData.ts"
Cohesion: 0.70
Nodes (4): inside(), qaDataDir(), QaStart, real()

## Knowledge Gaps
- **1 isolated node(s):** `RFC-9110`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 545 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **13 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `t()` connect `t` to `manager.test.ts`, `main/index.ts`, `bridge.ts`, `audio/loopback.ts`, `Overlay.tsx`, `audio.ts`, `App.tsx`, `preflight.ts`, `SessionManager`, `vitest`, `errors.ts`, `diagnostics.ts`, `AsrManager`, `Overlay.tsx`, `i18n.test.ts`, `errors.ts`, `.request`, `asr-manager.test.ts`, `runner.ts`, `whisper.ts`, `windows.ts`, `assets.ts`, `api.ts`, `session/manager.ts`, `QuestionEvent`, `Onboarding.tsx`, `Picker.tsx`, `core.test.ts`, `importers.ts`, `capture.ts`, `shared/loopback.ts`, `i18n/index.ts`, `silero.ts`, `BudgetManager`, `WhisperSidecar`, `scanProjectDir`?**
  _High betweenness centrality (0.126) - this node is a cross-community bridge._
- **Are the 6 inferred relationships involving `registerIpc()` (e.g. with `.devices()` and `.stop()`) actually correct?**
  _`registerIpc()` has 6 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-9110` to the rest of the system?**
  _1 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `manager.test.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.14153846153846153 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `vitest` to `manager.test.ts`, `importers.ts`, `audio/loopback.ts`, `Overlay.tsx`, `preflight.ts`, `errors.ts`, `Overlay.tsx`, `i18n.test.ts`, `redact.ts`, `audio-fallback.test.ts`, `mac-media.test.ts`, `asr-manager.test.ts`, `runner.ts`, `db.ts`, `whisper.ts`, `settle.ts`, `package.json`, `windows.ts`, `assets.ts`, `lockdown.test.ts`, `devDependencies`, `session/manager.ts`, `whisper-spawn.test.ts`, `core.test.ts`, `settings.ts`, `vad.test.ts`, `importers.ts`, `shared/loopback.ts`, `gemini.test.ts`, `SystemAudioMessage`?**
  _High betweenness centrality (0.100) - this node is a cross-community bridge._
- **Should `importers.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.11363636363636363 - nodes in this community are weakly interconnected._
- **Why does `build` connect `build` to `package.json`, `electronFuses`, `mac`, `win`, `after-pack.cjs`, `nsis`?**
  _High betweenness centrality (0.089) - this node is a cross-community bridge._