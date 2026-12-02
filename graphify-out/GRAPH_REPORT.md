# Graph Report - pragma  (2026-12-02)

## Corpus Check
- 138 files · ~125,385 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: (none) 3, .nsh 2, .plist 1)

## Summary
- 1661 nodes · 4306 edges · 84 communities (76 shown, 8 thin omitted)
- Extraction: 95% EXTRACTED · 5% INFERRED · 0% AMBIGUOUS · INFERRED: 194 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `a3eca8d6`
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
- SettingsPage.tsx
- extract.ts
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
- coordinator.test.ts
- whisper-spawn.test.ts
- stream
- coordinator.ts
- probeLevel
- Picker.tsx
- scripts
- core.test.ts
- settings.ts
- vad.test.ts
- importers.ts
- nsis
- capture.ts
- RemotePolicy
- i18n/index.ts
- providers.test.ts
- silero.ts
- extendInfo
- Vad
- directories
- permissions.ts
- electron.vite.config.ts
- electronFuses
- win
- db.ts
- tk
- build.d.ts
- Child
- WhisperSidecar
- dmg
- scanProjectDir
- after-pack.cjs
- installer.test.ts
- ImportChild

## God Nodes (most connected - your core abstractions)
1. `t()` - 158 edges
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
- `stream()` --calls--> `fromHttp()`  [EXTRACTED]
  tests/pragma.test.ts → src/main/providers/errors.ts
- `adapter()` --calls--> `createAdapter()`  [EXTRACTED]
  tests/providers.test.ts → src/main/providers/factory.ts

## Import Cycles
- None detected.

## Communities (84 total, 8 thin omitted)

### Community 0 - "manager.test.ts"
Cohesion: 0.06
Nodes (28): fallbackNotifier(), Sessions, BudgetDecision, BudgetDeps, BudgetManager, dayKey(), UI_LANGS, DEVICE_LOST_NOTICE (+20 more)

### Community 1 - "Pragma"
Cohesion: 0.18
Nodes (10): Pragma, Встановлення, Гарячі клавіші (за замовчуванням), Крок 1. Додайте API-ключ або локальну модель, Крок 2. Налаштуйте предмет (Профіль), Крок 3. Завантажте локальне розпізнавання мовлення, Крок 4 (за бажанням). Підключіть Telegram-пульт, Локальна розробка та збірка (+2 more)

### Community 2 - "importers.ts"
Cohesion: 0.16
Nodes (13): ExtractFailure, ExtractResult, extractInProcess(), memoryMb(), extractIsolated(), IsolateOptions, live, REASONS (+5 more)

### Community 3 - "t"
Cohesion: 0.09
Nodes (31): Live(), Prov(), Onboarding(), StepAsr(), StepAudio(), StepConsent(), StepLang(), StepModel() (+23 more)

### Community 4 - "main/index.ts"
Cohesion: 0.10
Nodes (47): afterStart(), applyProtection(), applySettings(), applyWindowProtection(), asrConfig(), beginRegion(), broadcast(), dataDir (+39 more)

### Community 5 - "bridge.ts"
Cohesion: 0.09
Nodes (22): BTN_ANSWER, BTN_MODEL, BTN_PAUSE, BTN_PROFILE, BTN_RESUME, BTN_SCREEN, BTN_STATUS, BTN_STOP (+14 more)

### Community 6 - "audio/loopback.ts"
Cohesion: 0.06
Nodes (19): { join }, { readFileSync }, build(), { execFileSync }, { join }, { mkdirSync }, decodeConsole(), exec (+11 more)

### Community 7 - "Overlay.tsx"
Cohesion: 0.23
Nodes (14): blanksBefore(), bold(), bulletLines(), codeSpans(), limit(), Markdown(), MarkdownInline(), Piece (+6 more)

### Community 8 - "audio.ts"
Cohesion: 0.12
Nodes (19): AudioCapture, CaptureOptions, Channel, CUT_LIMIT_MS, CUT_PAUSE_FRAMES, HANGOVER_FRAMES, OnEnded, OnFrame (+11 more)

### Community 9 - "types.ts"
Cohesion: 0.09
Nodes (22): MODIFIER_ALIASES, SHORTCUT_LABEL, ActiveQuestion, AnswerStatus, AnswerStyle, AsrInstallResult, AsrPreflightIssue, ComponentState (+14 more)

### Community 10 - "App.tsx"
Cohesion: 0.19
Nodes (9): App(), Page, ProfilePage(), reindexDir(), km, useAsrFeed(), useFeed(), useSettingsFeed() (+1 more)

### Community 11 - "preflight.ts"
Cohesion: 0.11
Nodes (15): canBindLoopback(), checkEnvironment(), checkServer(), CheckState, cpuFeatures(), MSG, parseCpuProbe(), PreflightDeps (+7 more)

### Community 12 - "SessionManager"
Cohesion: 0.06
Nodes (21): PromptInput, AnswerBoard, Inflight, SessionDeps, SessionManager, proceed(), SpeechWait, StreamSlot (+13 more)

### Community 13 - "vitest"
Cohesion: 0.13
Nodes (10): vitest, ROOT, extractText(), importDoc(), { build }, ROOT, blocked, M (+2 more)

### Community 14 - "errors.ts"
Cohesion: 0.14
Nodes (13): RFC-9110, BlockedListener, ProviderError, UrlCheck, mapError(), extractMessage(), fromHttp(), MESSAGES (+5 more)

### Community 15 - "diagnostics.ts"
Cohesion: 0.11
Nodes (19): DiagDeps, ROLE_LABEL, runDiagnostics(), isLoopbackUrl(), NetGuard, TestResult, isLocalTarget(), ProviderRegistry (+11 more)

### Community 16 - "detector.ts"
Cohesion: 0.10
Nodes (28): askBehindPleasantry(), askBesideCourtesy(), askBesidePlainCourtesy(), asks(), CALLED, classify(), CODING, COURTESY (+20 more)

### Community 19 - "QuestionCoordinator"
Cohesion: 0.14
Nodes (5): mergeKind(), QuestionCoordinator, Classification, Candidate, UtteranceKind

### Community 20 - "Overlay.tsx"
Cohesion: 0.14
Nodes (17): react-dom, emptySnapshot(), MAC_SYMBOLS, NAMED, pretty(), WIN_NAMES, codeBlocks(), Overlay() (+9 more)

### Community 21 - "i18n.test.ts"
Cohesion: 0.19
Nodes (10): typescript@^5.9.3, typescript, DICT, detectUiLang(), NOT_UI, ROOT, runsAtImport(), Scan (+2 more)

### Community 22 - "redact.ts"
Cohesion: 0.22
Nodes (11): EnvFacts, handle(), log(), systemAudio, buildReport(), ReportInput, redact(), redactDeep() (+3 more)

### Community 23 - "audio-fallback.test.ts"
Cohesion: 0.10
Nodes (19): ProbeResult, EARLY_ENDS, HELPER_RESTARTS, STABLE_MS, HelperFailure, createMediaStreamSource(), DEVICES, getDisplayMedia (+11 more)

### Community 24 - "errors.ts"
Cohesion: 0.13
Nodes (19): AdapterDeps, joinUrl(), ProviderAdapter, AnthropicAdapter, rejectsParam(), createAdapter(), GeminiAdapter, send() (+11 more)

### Community 25 - "makePdf"
Cohesion: 0.26
Nodes (8): makePdf(), objKey(), stream(), md5(), PAD, padPw(), PdfOptions, rc4()

### Community 26 - "check"
Cohesion: 0.09
Nodes (22): env, runs-on, steps, strategy, ELECTRON_SKIP_BINARY_DOWNLOAD, jobs, check, os (+14 more)

### Community 27 - "with"
Cohesion: 0.09
Nodes (21): runs-on, steps, timeout-minutes, jobs, build, name, on, workflow_dispatch (+13 more)

### Community 28 - "SettingsPage.tsx"
Cohesion: 0.23
Nodes (16): AudioTab(), ProvidersTab(), DiagnosticsTab(), OverlayTab(), PrivacyTab(), SettingsPage(), shortcutProblem(), ShortcutsTab() (+8 more)

### Community 29 - "extract.ts"
Cohesion: 0.27
Nodes (7): docxText(), extract(), ExtractJob, OLE, pdfPages(), reasonOf(), Refusal

### Community 30 - "with"
Cohesion: 0.07
Nodes (34): runs-on, steps, timeout-minutes, cancel-in-progress, group, GH_TOKEN, TAG, jobs (+26 more)

### Community 31 - "asr-manager.test.ts"
Cohesion: 0.10
Nodes (9): AsrManagerOptions, CFG, failing(), FakeSidecar, gate(), hangs(), isWarmup(), servers (+1 more)

### Community 32 - "runner.ts"
Cohesion: 0.15
Nodes (14): appError(), isRetryable(), toAppError(), estimateTokens(), RunCallbacks, RunOptions, RunResult, runStream() (+6 more)

### Community 33 - "db.ts"
Cohesion: 0.17
Nodes (11): Bm25Index, Chunk, chunkText(), extractLineNumbers(), retrieveKnowledge(), sliceLineWindow(), STOP, tokenize() (+3 more)

### Community 34 - "PreserveSig"
Cohesion: 0.05
Nodes (12): Loopback, DeviceUnavailableException, IAudioCaptureClient, IAudioClient, IMMDevice, IMMDeviceCollection, IMMDeviceEnumerator, IPropertyStore (+4 more)

### Community 35 - "tk"
Cohesion: 0.21
Nodes (4): CaptureController, helperDevice(), outputSignature(), Source

### Community 36 - "whisper.ts"
Cohesion: 0.13
Nodes (22): AsrBackend, AsrConfig, AsrJob, LANGS, MAX_BACKLOG_MS, requestTimeoutMs(), applyVocabulary(), connectionLost() (+14 more)

### Community 37 - "settle.ts"
Cohesion: 0.15
Nodes (8): CUT_ACK_MS, SETTLE_MS, SettleDeps, SpeechSettler, run(), within(), CutWhen, setup()

### Community 38 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, baseUrl, esModuleInterop, isolatedModules, jsx, lib, module, moduleResolution (+10 more)

### Community 39 - "package.json"
Cohesion: 0.14
Nodes (17): author, dependencies, @anthropic-ai/sdk@^1.3.0, mammoth@^1.13.0, pdfjs-dist@^6.5.438, tesseract.js@^7.0.0, description, license (+9 more)

### Community 40 - "windows.ts"
Cohesion: 0.19
Nodes (12): DEFAULT_SETTINGS, attachContextMenu(), createDashboard(), createOverlay(), createPicker(), defaultOverlayBounds(), load(), preload (+4 more)

### Community 41 - "mac"
Cohesion: 0.15
Nodes (13): mac, asarUnpack, category, entitlements, entitlementsInherit, files, hardenedRuntime, icon (+5 more)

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
Cohesion: 0.20
Nodes (9): build, afterPack, appId, asarUnpack, beforePack, electronLanguages, extraResources, files (+1 more)

### Community 46 - "devDependencies"
Cohesion: 0.13
Nodes (15): devDependencies, electron@45.1.0, electron-builder@^26.18.0, react@^19.3.1, react-dom@^19.3.1, @types/node@^24.19.2, @types/react@^19.3.0, @types/react-dom@^19.3.0 (+7 more)

### Community 47 - "png.ts"
Cohesion: 0.20
Nodes (11): appIcon(), dmin(), chunk(), crc32(), CRC_TABLE, makeIco(), makePng(), Pixel (+3 more)

### Community 48 - "bitmapFontPdf"
Cohesion: 1.00
Nodes (3): bitmapFontPdf(), obj(), stream()

### Community 49 - "api.ts"
Cohesion: 0.14
Nodes (23): Ctx, MAC_ASR_OPTIONS, PANE_LABEL, PlaybackDeviceSelect(), WIN_ASR_OPTIONS, ROLE_LABEL, ErrorText(), CaptureMsg (+15 more)

### Community 50 - "coordinator.test.ts"
Cohesion: 0.43
Nodes (7): answered(), asked(), coord(), cut(), hear(), u(), id()

### Community 51 - "whisper-spawn.test.ts"
Cohesion: 0.20
Nodes (6): dir, exe(), fake, live(), manager(), Proc

### Community 53 - "coordinator.ts"
Cohesion: 0.20
Nodes (10): CoordinatorOptions, Decision, DEFAULT_COORDINATOR, Joins, Tracked, Utterance, isExpandRequest(), normalize() (+2 more)

### Community 54 - "probeLevel"
Cohesion: 0.21
Nodes (7): CancelledError, onMac(), openRemote(), openStream(), probeLevel(), remoteError(), vadConfig()

### Community 55 - "Picker.tsx"
Cohesion: 0.22
Nodes (8): barPos(), holePath(), LANGS, norm(), Picker(), move(), Rect, rectStyle()

### Community 56 - "scripts"
Cohesion: 0.15
Nodes (13): scripts, build, dev, dist, dist:dir, dist:mac, dist:qa, icon (+5 more)

### Community 57 - "core.test.ts"
Cohesion: 0.21
Nodes (6): known, PATTERNS, registerSecret(), unregisterSecret(), Cipher, SecretStore

### Community 58 - "settings.ts"
Cohesion: 0.21
Nodes (7): deepMerge(), readJson(), SettingsStore, writeJson(), migrateAccelerator(), normalizeAccelerator(), DeepPartial

### Community 59 - "vad.test.ts"
Cohesion: 0.30
Nodes (8): Utterance, VadConfig, live(), phrase(), feed(), run(), silence(), speech()

### Community 60 - "importers.ts"
Cohesion: 0.14
Nodes (15): CODE_EXTS, CODE_NAMES, Extract, failureText(), fromPages(), htmlToText(), IGNORE_DIRS, ImportedDocument (+7 more)

### Community 61 - "nsis"
Cohesion: 0.20
Nodes (10): nsis, allowToChangeInstallationDirectory, artifactName, createDesktopShortcut, deleteAppDataOnUninstall, include, oneClick, perMachine (+2 more)

### Community 62 - "capture.ts"
Cohesion: 0.13
Nodes (13): captureAndAnswerWithScreen(), quickSnapScreen(), screenCtx(), voiceAndScreen(), captureAutoScreenContext(), CaptureContext, captureDisplayPng(), dispatchScreenImage() (+5 more)

### Community 63 - "RemotePolicy"
Cohesion: 0.20
Nodes (5): Ended, LoopbackStartError, openHelper(), RemotePolicy, LoopbackFailure

### Community 64 - "i18n/index.ts"
Cohesion: 0.16
Nodes (17): react, exportSession(), KIND, Row, ts(), History(), Home(), KIND_LABEL (+9 more)

### Community 65 - "providers.test.ts"
Cohesion: 0.22
Nodes (9): adapter(), guard, lastBody, lastHeaders, Mode, noSleep, reply(), req (+1 more)

### Community 66 - "silero.ts"
Cohesion: 0.16
Nodes (5): onnxruntime-node@^1.31.1, onnxruntime-node, Ort, SileroGate, FetchFn

### Community 67 - "extendInfo"
Cohesion: 0.50
Nodes (4): NSAudioCaptureUsageDescription, NSMicrophoneUsageDescription, NSScreenCaptureUsageDescription, extendInfo

### Community 69 - "directories"
Cohesion: 0.67
Nodes (3): directories, buildResources, output

### Community 70 - "permissions.ts"
Cohesion: 0.24
Nodes (10): electron, lockDownSessions(), ensureMicrophone(), isMac(), mediaAccess(), openPrivacyPane(), PANES, screenSources() (+2 more)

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

### Community 79 - "dmg"
Cohesion: 0.67
Nodes (3): dmg, artifactName, writeUpdateInfo

### Community 83 - "after-pack.cjs"
Cohesion: 0.33
Nodes (3): ADDED, { dirname, join }, { mkdirSync, readdirSync, writeFileSync }

### Community 84 - "installer.test.ts"
Cohesion: 0.16
Nodes (11): inside(), qaDataDir(), QaStart, real(), { build, productName }, { manifest, installedFiles }, nsh, ROOT (+3 more)

## Knowledge Gaps
- **1 isolated node(s):** `RFC-9110`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 546 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **8 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `t()` connect `t` to `manager.test.ts`, `main/index.ts`, `bridge.ts`, `audio/loopback.ts`, `audio.ts`, `App.tsx`, `preflight.ts`, `SessionManager`, `vitest`, `errors.ts`, `diagnostics.ts`, `AsrManager`, `Overlay.tsx`, `i18n.test.ts`, `errors.ts`, `SettingsPage.tsx`, `asr-manager.test.ts`, `runner.ts`, `whisper.ts`, `windows.ts`, `assets.ts`, `api.ts`, `probeLevel`, `Picker.tsx`, `core.test.ts`, `importers.ts`, `capture.ts`, `RemotePolicy`, `i18n/index.ts`, `silero.ts`, `permissions.ts`, `WhisperSidecar`, `scanProjectDir`?**
  _High betweenness centrality (0.139) - this node is a cross-community bridge._
- **Are the 6 inferred relationships involving `registerIpc()` (e.g. with `.devices()` and `.stop()`) actually correct?**
  _`registerIpc()` has 6 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-9110` to the rest of the system?**
  _1 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `manager.test.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.06328320802005012 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `vitest` to `manager.test.ts`, `importers.ts`, `audio/loopback.ts`, `Overlay.tsx`, `audio.ts`, `preflight.ts`, `errors.ts`, `Overlay.tsx`, `i18n.test.ts`, `redact.ts`, `audio-fallback.test.ts`, `asr-manager.test.ts`, `runner.ts`, `db.ts`, `whisper.ts`, `settle.ts`, `package.json`, `windows.ts`, `assets.ts`, `lockdown.test.ts`, `devDependencies`, `coordinator.test.ts`, `whisper-spawn.test.ts`, `stream`, `settings.ts`, `vad.test.ts`, `importers.ts`, `providers.test.ts`, `installer.test.ts`?**
  _High betweenness centrality (0.094) - this node is a cross-community bridge._
- **Should `t` be split into smaller, more focused modules?**
  _Cohesion score 0.08599033816425121 - nodes in this community are weakly interconnected._
- **Why does `build` connect `build` to `directories`, `package.json`, `electronFuses`, `mac`, `win`, `dmg`, `after-pack.cjs`, `nsis`?**
  _High betweenness centrality (0.088) - this node is a cross-community bridge._