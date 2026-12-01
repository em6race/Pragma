# Graph Report - pragma  (2026-12-02)

## Corpus Check
- 137 files · ~123,736 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: (none) 3, .nsh 2, .plist 1)

## Summary
- 1653 nodes · 4277 edges · 82 communities (73 shown, 9 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 194 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `90015b47`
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
- registry.ts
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
- pdf-fallback.test.ts
- api.ts
- session/manager.ts
- whisper-spawn.test.ts
- stream
- QuestionEvent
- guard.ts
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
- dependencies
- electron
- electron.vite.config.ts
- electronFuses
- win
- db.ts
- tk
- build.d.ts
- Child
- extendInfo
- directories
- dmg
- scanProjectDir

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
- `onMac()` --calls--> `AsrAssets`  [EXTRACTED]
  tests/mac-port.test.ts → src/main/asr/assets.ts
- `onWindows()` --calls--> `AsrAssets`  [EXTRACTED]
  tests/mac-port.test.ts → src/main/asr/assets.ts
- `setup()` --calls--> `AsrManager`  [EXTRACTED]
  tests/asr-manager.test.ts → src/main/asr/manager.ts
- `manager()` --calls--> `AsrManager`  [EXTRACTED]
  tests/whisper-spawn.test.ts → src/main/asr/manager.ts
- `importDoc()` --indirect_call--> `extract()`  [INFERRED]
  tests/helpers/import.ts → src/main/context/extract.ts

## Import Cycles
- None detected.

## Communities (82 total, 9 thin omitted)

### Community 0 - "manager.test.ts"
Cohesion: 0.14
Nodes (12): cutShort(), FakeAdapter, heard(), live(), presses(), quiet(), setup(), sleep() (+4 more)

### Community 1 - "Pragma"
Cohesion: 0.18
Nodes (10): Pragma, Встановлення, Гарячі клавіші (за замовчуванням), Крок 1. Додайте API-ключ або локальну модель, Крок 2. Налаштуйте предмет (Профіль), Крок 3. Завантажте локальне розпізнавання мовлення, Крок 4 (за бажанням). Підключіть Telegram-пульт, Локальна розробка та збірка (+2 more)

### Community 2 - "importers.ts"
Cohesion: 0.10
Nodes (21): docxText(), extract(), ExtractFailure, ExtractJob, ExtractResult, OLE, pdfPages(), reasonOf() (+13 more)

### Community 3 - "t"
Cohesion: 0.08
Nodes (48): Onboarding(), StepAsr(), StepAudio(), StepConsent(), StepLang(), StepModel(), StepProfile(), STEPS (+40 more)

### Community 4 - "main/index.ts"
Cohesion: 0.10
Nodes (45): afterStart(), applyProtection(), applySettings(), applyWindowProtection(), asrConfig(), beginRegion(), broadcast(), dataDir (+37 more)

### Community 5 - "bridge.ts"
Cohesion: 0.09
Nodes (22): BTN_ANSWER, BTN_MODEL, BTN_PAUSE, BTN_PROFILE, BTN_RESUME, BTN_SCREEN, BTN_STATUS, BTN_STOP (+14 more)

### Community 6 - "audio/loopback.ts"
Cohesion: 0.06
Nodes (19): { join }, { readFileSync }, build(), { execFileSync }, { join }, { mkdirSync }, decodeConsole(), exec (+11 more)

### Community 7 - "Overlay.tsx"
Cohesion: 0.15
Nodes (18): react, History(), Live(), Prov(), Meter(), blanksBefore(), bold(), codeSpans() (+10 more)

### Community 8 - "audio.ts"
Cohesion: 0.09
Nodes (25): AudioCapture, CancelledError, CaptureOptions, Channel, CUT_LIMIT_MS, CUT_PAUSE_FRAMES, Ended, HANGOVER_FRAMES (+17 more)

### Community 9 - "types.ts"
Cohesion: 0.08
Nodes (23): BudgetDecision, BudgetDeps, BudgetManager, dayKey(), ActiveQuestion, AnswerStatus, AnswerStyle, AsrInstallResult (+15 more)

### Community 10 - "App.tsx"
Cohesion: 0.25
Nodes (9): TelegramDeps, App(), Page, km, useAsrFeed(), useFeed(), useSettingsFeed(), useSnapshot() (+1 more)

### Community 11 - "preflight.ts"
Cohesion: 0.09
Nodes (20): MAC_INSTALL_HINT, canBindLoopback(), checkEnvironment(), checkServer(), CheckState, cpuFeatures(), MSG, parseCpuProbe() (+12 more)

### Community 12 - "SessionManager"
Cohesion: 0.12
Nodes (4): SessionManager, ComponentStatus, StatusMsg, TranscriptSegment

### Community 13 - "vitest"
Cohesion: 0.08
Nodes (19): vitest, ADDED, { dirname, join }, { mkdirSync, readdirSync, writeFileSync }, inside(), qaDataDir(), QaStart, real() (+11 more)

### Community 14 - "registry.ts"
Cohesion: 0.20
Nodes (10): AdapterDeps, ProviderAdapter, TestResult, AnthropicAdapter, ProviderTestReport, RED_PNG, ResolvedTarget, ProviderConfig (+2 more)

### Community 15 - "diagnostics.ts"
Cohesion: 0.13
Nodes (14): DiagDeps, ROLE_LABEL, runDiagnostics(), toAppError(), isLocalTarget(), ProviderRegistry, captureAutoScreenContext(), CaptureContext (+6 more)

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
Cohesion: 0.22
Nodes (11): EnvFacts, handle(), log(), systemAudio, buildReport(), ReportInput, redact(), redactDeep() (+3 more)

### Community 23 - "audio-fallback.test.ts"
Cohesion: 0.10
Nodes (17): EARLY_ENDS, HELPER_RESTARTS, STABLE_MS, createMediaStreamSource(), DEVICES, getDisplayMedia, HELPER_FAILURES, helperStart (+9 more)

### Community 24 - "errors.ts"
Cohesion: 0.14
Nodes (21): RFC-9110, ProviderError, joinUrl(), mapError(), appError(), extractMessage(), fromHttp(), MESSAGES (+13 more)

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
Nodes (10): AsrManagerOptions, requestTimeoutMs(), CFG, failing(), FakeSidecar, gate(), hangs(), isWarmup() (+2 more)

### Community 32 - "runner.ts"
Cohesion: 0.12
Nodes (18): isRetryable(), createAdapter(), estimateTokens(), RunCallbacks, RunOptions, RunResult, runStream(), tailPrefix() (+10 more)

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
Cohesion: 0.11
Nodes (24): AsrBackend, AsrConfig, LANGS, MAX_BACKLOG_MS, applyVocabulary(), connectionLost(), diagnoseWhisperFailure(), encodeWav() (+16 more)

### Community 37 - "settle.ts"
Cohesion: 0.13
Nodes (10): AsrJob, CUT_ACK_MS, SETTLE_MS, SettleDeps, SpeechSettler, run(), within(), CutWhen (+2 more)

### Community 38 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, baseUrl, esModuleInterop, isolatedModules, jsx, lib, module, moduleResolution (+10 more)

### Community 39 - "package.json"
Cohesion: 0.18
Nodes (10): author, description, electron-builder@^26.18.0, license, main, name, private, productName (+2 more)

### Community 40 - "windows.ts"
Cohesion: 0.15
Nodes (14): makeDashboard(), toTray(), DEFAULT_SETTINGS, createDashboard(), createOverlay(), createPicker(), defaultOverlayBounds(), load() (+6 more)

### Community 41 - "mac"
Cohesion: 0.15
Nodes (13): mac, asarUnpack, category, entitlements, entitlementsInherit, files, hardenedRuntime, icon (+5 more)

### Community 42 - "assets.ts"
Cohesion: 0.11
Nodes (11): AsrAssets, BINARIES, findFile(), isExecutable(), MAC_BIN_DIRS, ModelAsset, MODELS, Progress (+3 more)

### Community 43 - "prompt.ts"
Cohesion: 0.14
Nodes (17): BUDGETS, buildPrompt(), BuiltPrompt, DEFENSE_PRESETS, detectLang(), fence(), FORMAT, LANG_NAME (+9 more)

### Community 44 - "lockdown.test.ts"
Cohesion: 0.19
Nodes (11): bypassProxyForLoopback(), DEBUG_SWITCHES, forbiddenSwitch(), ignoreDevServer(), LAUNCHER_SWITCHES, LockdownHost, released(), requireValidCertificates() (+3 more)

### Community 45 - "build"
Cohesion: 0.20
Nodes (9): build, afterPack, appId, asarUnpack, beforePack, electronLanguages, extraResources, files (+1 more)

### Community 46 - "devDependencies"
Cohesion: 0.14
Nodes (14): devDependencies, electron@45.1.0, react@^19.3.1, @types/node@^24.19.2, @types/react@^19.3.0, @types/react-dom@^19.3.0, typescript@^5.9.3, vite@^8.0.0 (+6 more)

### Community 47 - "png.ts"
Cohesion: 0.22
Nodes (11): appIcon(), dmin(), chunk(), crc32(), CRC_TABLE, makeIco(), makePng(), Pixel (+3 more)

### Community 48 - "pdf-fallback.test.ts"
Cohesion: 0.17
Nodes (9): extractText(), importDoc(), bitmapFontPdf(), obj(), stream(), blocked, M, printed (+1 more)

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

### Community 54 - "guard.ts"
Cohesion: 0.20
Nodes (6): BlockedListener, checkEndpoint(), isLoopbackUrl(), NetGuard, UrlCheck, AppError

### Community 55 - "Picker.tsx"
Cohesion: 0.18
Nodes (9): PickerInit, barPos(), holePath(), LANGS, norm(), Picker(), move(), Rect (+1 more)

### Community 56 - "scripts"
Cohesion: 0.15
Nodes (13): scripts, build, dev, dist, dist:dir, dist:mac, dist:qa, icon (+5 more)

### Community 57 - "core.test.ts"
Cohesion: 0.13
Nodes (13): chunkText(), exportSession(), KIND, Row, ts(), known, PATTERNS, registerSecret() (+5 more)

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
Cohesion: 0.19
Nodes (15): electron, captureAndAnswerWithScreen(), lockDownSessions(), quickSnapScreen(), screenCtx(), voiceAndScreen(), ensureMicrophone(), isMac() (+7 more)

### Community 63 - "shared/loopback.ts"
Cohesion: 0.16
Nodes (11): fallbackNotifier(), Sessions, tMsg(), DEVICE_LOST_NOTICE, LOOPBACK_REASON, SYSTEM_FALLBACK, SYSTEM_FALLBACK_NOTICE, fallback (+3 more)

### Community 64 - "i18n/index.ts"
Cohesion: 0.21
Nodes (12): Home(), KIND_LABEL, PRESET_LABEL, STYLE_LABEL, fmtDate(), Status(), COLUMN, LOCALE (+4 more)

### Community 65 - "gemini.test.ts"
Cohesion: 0.18
Nodes (7): GeminiAdapter, send(), thinkingOptions(), Sent, server(), ask(), fetch()

### Community 66 - "silero.ts"
Cohesion: 0.40
Nodes (3): onnxruntime-node@^1.31.1, onnxruntime-node, Ort

### Community 67 - ".answerNow"
Cohesion: 0.27
Nodes (3): proceed(), SpeechWait, SetupOpts

### Community 69 - "dependencies"
Cohesion: 0.22
Nodes (9): dependencies, @anthropic-ai/sdk@^1.3.0, mammoth@^1.13.0, pdfjs-dist@^6.5.438, tesseract.js@^7.0.0, @anthropic-ai/sdk, mammoth, pdfjs-dist (+1 more)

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

### Community 78 - "extendInfo"
Cohesion: 0.50
Nodes (4): NSAudioCaptureUsageDescription, NSMicrophoneUsageDescription, NSScreenCaptureUsageDescription, extendInfo

### Community 79 - "directories"
Cohesion: 0.67
Nodes (3): directories, buildResources, output

### Community 80 - "dmg"
Cohesion: 0.67
Nodes (3): dmg, artifactName, writeUpdateInfo

## Knowledge Gaps
- **1 isolated node(s):** `RFC-9110`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 545 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `t()` connect `t` to `manager.test.ts`, `main/index.ts`, `bridge.ts`, `audio/loopback.ts`, `Overlay.tsx`, `audio.ts`, `types.ts`, `App.tsx`, `preflight.ts`, `SessionManager`, `registry.ts`, `diagnostics.ts`, `AsrManager`, `Overlay.tsx`, `i18n.test.ts`, `errors.ts`, `.request`, `asr-manager.test.ts`, `runner.ts`, `whisper.ts`, `windows.ts`, `assets.ts`, `pdf-fallback.test.ts`, `api.ts`, `session/manager.ts`, `QuestionEvent`, `guard.ts`, `Picker.tsx`, `core.test.ts`, `importers.ts`, `capture.ts`, `shared/loopback.ts`, `i18n/index.ts`, `silero.ts`, `scanProjectDir`?**
  _High betweenness centrality (0.125) - this node is a cross-community bridge._
- **Are the 6 inferred relationships involving `registerIpc()` (e.g. with `.devices()` and `.stop()`) actually correct?**
  _`registerIpc()` has 6 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-9110` to the rest of the system?**
  _1 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `manager.test.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.14 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `vitest` to `manager.test.ts`, `importers.ts`, `audio/loopback.ts`, `Overlay.tsx`, `preflight.ts`, `registry.ts`, `Overlay.tsx`, `i18n.test.ts`, `redact.ts`, `audio-fallback.test.ts`, `mac-media.test.ts`, `asr-manager.test.ts`, `runner.ts`, `db.ts`, `whisper.ts`, `settle.ts`, `package.json`, `windows.ts`, `lockdown.test.ts`, `devDependencies`, `pdf-fallback.test.ts`, `session/manager.ts`, `whisper-spawn.test.ts`, `core.test.ts`, `settings.ts`, `vad.test.ts`, `importers.ts`, `shared/loopback.ts`, `gemini.test.ts`?**
  _High betweenness centrality (0.105) - this node is a cross-community bridge._
- **Should `importers.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.0960960960960961 - nodes in this community are weakly interconnected._
- **Why does `build` connect `build` to `package.json`, `electronFuses`, `mac`, `win`, `vitest`, `directories`, `dmg`, `nsis`?**
  _High betweenness centrality (0.089) - this node is a cross-community bridge._