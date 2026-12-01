# Graph Report - pragma  (2026-12-01)

## Corpus Check
- 136 files · ~122,254 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: (none) 3, .nsh 2, .plist 1)

## Summary
- 1642 nodes · 4215 edges · 77 communities (71 shown, 6 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 187 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `7fdcec5f`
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
- adapter.ts
- registry.ts
- detector.ts
- Db
- AsrManager
- QuestionCoordinator
- SettingsPage.tsx
- i18n/index.ts
- redact.ts
- audio-fallback.test.ts
- errors.ts
- import-errors.test.ts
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
- AsrAssets
- prompt.ts
- lockdown.test.ts
- build
- devDependencies
- png.ts
- pdf-fallback.test.ts
- asr/manager.ts
- session/manager.ts
- whisper-spawn.test.ts
- audio.test.ts
- QuestionEvent
- guard.ts
- Picker.tsx
- scripts
- SecretStore
- settings.ts
- vad.test.ts
- WhisperSidecar
- nsis
- qa-build.test.ts
- Ocr
- coordinator.ts
- providers.test.ts
- silero.ts
- .answerNow
- Vad
- coordinator.test.ts
- electron
- electron.vite.config.ts
- electronFuses
- win
- after-pack.cjs
- presets.ts
- build.d.ts

## God Nodes (most connected - your core abstractions)
1. `t()` - 156 edges
2. `SessionManager` - 61 edges
3. `registerIpc()` - 50 edges
4. `vitest` - 42 edges
5. `Db` - 40 edges
6. `QuestionCoordinator` - 35 edges
7. `AsrManager` - 34 edges
8. `tk()` - 33 edges
9. `Source` - 28 edges
10. `Settings` - 25 edges

## Surprising Connections (you probably didn't know these)
- `card()` --indirect_call--> `WaitingCard()`  [INFERRED]
  tests/waiting-card.test.ts → src/renderer/overlay/WaitingCard.tsx
- `setup()` --calls--> `AsrManager`  [EXTRACTED]
  tests/asr-manager.test.ts → src/main/asr/manager.ts
- `manager()` --calls--> `AsrManager`  [EXTRACTED]
  tests/whisper-spawn.test.ts → src/main/asr/manager.ts
- `importDoc()` --indirect_call--> `extract()`  [INFERRED]
  tests/helpers/import.ts → src/main/context/extract.ts
- `adapter()` --calls--> `createAdapter()`  [EXTRACTED]
  tests/providers.test.ts → src/main/providers/factory.ts

## Import Cycles
- None detected.

## Communities (77 total, 6 thin omitted)

### Community 0 - "manager.test.ts"
Cohesion: 0.06
Nodes (30): fallbackNotifier(), Sessions, BudgetDecision, BudgetDeps, BudgetManager, dayKey(), tMsg(), DEVICE_LOST_NOTICE (+22 more)

### Community 1 - "Pragma"
Cohesion: 0.18
Nodes (10): Pragma, Встановлення, Гарячі клавіші (за замовчуванням), Крок 1. Додайте API-ключ або локальну модель, Крок 2. Налаштуйте предмет (Профіль), Крок 3. Завантажте локальне розпізнавання мовлення, Крок 4 (за бажанням). Підключіть Telegram-пульт, Локальна розробка та збірка (+2 more)

### Community 2 - "importers.ts"
Cohesion: 0.06
Nodes (35): docxText(), extract(), ExtractFailure, ExtractJob, ExtractResult, OLE, pdfPages(), reasonOf() (+27 more)

### Community 3 - "t"
Cohesion: 0.10
Nodes (38): Onboarding(), StepAsr(), StepAudio(), StepConsent(), StepLang(), StepModel(), StepProfile(), STEPS (+30 more)

### Community 4 - "main/index.ts"
Cohesion: 0.10
Nodes (47): chunkText(), afterStart(), applyProtection(), applySettings(), applyWindowProtection(), asrConfig(), beginRegion(), broadcast() (+39 more)

### Community 5 - "bridge.ts"
Cohesion: 0.09
Nodes (23): BTN_ANSWER, BTN_MODEL, BTN_PAUSE, BTN_PROFILE, BTN_RESUME, BTN_SCREEN, BTN_STATUS, BTN_STOP (+15 more)

### Community 6 - "audio/loopback.ts"
Cohesion: 0.09
Nodes (11): decodeConsole(), exec, LoopbackError, NativeLoopback, OEM_LABELS, oemCodePage(), scrubPaths(), Bridge (+3 more)

### Community 7 - "Overlay.tsx"
Cohesion: 0.12
Nodes (24): react-dom, Live(), Prov(), pretty(), blanksBefore(), bold(), bulletLines(), codeSpans() (+16 more)

### Community 8 - "audio.ts"
Cohesion: 0.09
Nodes (25): AudioCapture, CancelledError, CaptureOptions, Channel, CUT_LIMIT_MS, CUT_PAUSE_FRAMES, Ended, HANGOVER_FRAMES (+17 more)

### Community 9 - "types.ts"
Cohesion: 0.09
Nodes (32): CaptureMsg, InitialState, PickerInit, ActiveQuestion, AnswerStatus, AnswerStyle, AppSnapshot, AsrInstallResult (+24 more)

### Community 10 - "App.tsx"
Cohesion: 0.13
Nodes (21): react, App(), Ctx, Page, History(), Home(), KIND_LABEL, PRESET_LABEL (+13 more)

### Community 11 - "preflight.ts"
Cohesion: 0.10
Nodes (17): canBindLoopback(), checkEnvironment(), checkServer(), CheckState, cpuFeatures(), MSG, parseCpuProbe(), PreflightDeps (+9 more)

### Community 12 - "SessionManager"
Cohesion: 0.15
Nodes (4): Joins, SessionManager, ComponentStatus, TranscriptSegment

### Community 13 - "vitest"
Cohesion: 0.11
Nodes (15): vitest, { join }, { readFileSync }, build(), { execFileSync }, { join }, { mkdirSync }, detectLang() (+7 more)

### Community 14 - "adapter.ts"
Cohesion: 0.16
Nodes (14): AdapterDeps, joinUrl(), ProviderAdapter, AnthropicAdapter, createAdapter(), GeminiAdapter, send(), Thinking (+6 more)

### Community 15 - "registry.ts"
Cohesion: 0.16
Nodes (13): ROLE_LABEL, runDiagnostics(), TestResult, toAppError(), isLocalTarget(), ProviderRegistry, ProviderTestReport, RED_PNG (+5 more)

### Community 16 - "detector.ts"
Cohesion: 0.10
Nodes (28): askBehindPleasantry(), askBesideCourtesy(), askBesidePlainCourtesy(), asks(), CALLED, classify(), CODING, COURTESY (+20 more)

### Community 19 - "QuestionCoordinator"
Cohesion: 0.13
Nodes (6): mergeKind(), QuestionCoordinator, Classification, Candidate, UtteranceKind, scene()

### Community 20 - "SettingsPage.tsx"
Cohesion: 0.13
Nodes (19): ProvidersTab(), OverlayTab(), PrivacyTab(), SettingsPage(), shortcutProblem(), ShortcutsTab(), TABS, TelegramTab() (+11 more)

### Community 21 - "i18n/index.ts"
Cohesion: 0.11
Nodes (17): DICT, COLUMN, detectUiLang(), profileName(), setLang(), UI_LANG_NAMES, UI_LANGS, NOT_UI (+9 more)

### Community 22 - "redact.ts"
Cohesion: 0.13
Nodes (20): EnvFacts, exportSession(), KIND, Row, ts(), handle(), log(), registerShortcuts() (+12 more)

### Community 23 - "audio-fallback.test.ts"
Cohesion: 0.10
Nodes (17): EARLY_ENDS, HELPER_RESTARTS, STABLE_MS, createMediaStreamSource(), DEVICES, getDisplayMedia, HELPER_FAILURES, helperStart (+9 more)

### Community 24 - "errors.ts"
Cohesion: 0.17
Nodes (15): RFC-9110, ProviderError, mapError(), appError(), extractMessage(), fromHttp(), MESSAGES, rejectsGoogleKey() (+7 more)

### Community 25 - "import-errors.test.ts"
Cohesion: 0.11
Nodes (12): MAX_CHARS, LANGS, SHA256, makePdf(), objKey(), stream(), md5(), PAD (+4 more)

### Community 26 - "check"
Cohesion: 0.09
Nodes (22): env, runs-on, steps, strategy, ELECTRON_SKIP_BINARY_DOWNLOAD, jobs, check, os (+14 more)

### Community 27 - "with"
Cohesion: 0.09
Nodes (21): runs-on, steps, timeout-minutes, jobs, build, name, on, workflow_dispatch (+13 more)

### Community 28 - "mac-media.test.ts"
Cohesion: 0.18
Nodes (16): lockDownSessions(), ensureMicrophone(), isMac(), mediaAccess(), openPrivacyPane(), PANES, screenSources(), MAC_AUDIO_HINT (+8 more)

### Community 30 - "with"
Cohesion: 0.07
Nodes (34): runs-on, steps, timeout-minutes, cancel-in-progress, group, GH_TOKEN, TAG, jobs (+26 more)

### Community 31 - "asr-manager.test.ts"
Cohesion: 0.10
Nodes (9): AsrManagerOptions, CFG, failing(), FakeSidecar, gate(), hangs(), isWarmup(), servers (+1 more)

### Community 32 - "runner.ts"
Cohesion: 0.14
Nodes (12): isRetryable(), estimateTokens(), RunCallbacks, RunOptions, RunResult, runStream(), tailPrefix(), ThinkFilter (+4 more)

### Community 33 - "db.ts"
Cohesion: 0.13
Nodes (10): Bm25Index, Chunk, extractLineNumbers(), retrieveKnowledge(), sliceLineWindow(), STOP, tokenize(), MIGRATIONS (+2 more)

### Community 34 - "PreserveSig"
Cohesion: 0.05
Nodes (12): Loopback, DeviceUnavailableException, IAudioCaptureClient, IAudioClient, IMMDevice, IMMDeviceCollection, IMMDeviceEnumerator, IPropertyStore (+4 more)

### Community 35 - "tk"
Cohesion: 0.22
Nodes (6): CaptureController, openStream(), outputSignature(), remoteError(), tk(), Source

### Community 36 - "whisper.ts"
Cohesion: 0.16
Nodes (14): applyVocabulary(), diagnoseWhisperFailure(), FetchCause, freePort(), HALLUCINATIONS, HEADERS, isHallucination(), lev() (+6 more)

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
Cohesion: 0.16
Nodes (15): ensureOverlay(), makeDashboard(), toTray(), showOverlay(), toggleOverlay(), msgStatus(), createDashboard(), createOverlay() (+7 more)

### Community 41 - "mac"
Cohesion: 0.12
Nodes (17): mac, NSAudioCaptureUsageDescription, NSMicrophoneUsageDescription, NSScreenCaptureUsageDescription, asarUnpack, category, entitlements, entitlementsInherit (+9 more)

### Community 42 - "AsrAssets"
Cohesion: 0.18
Nodes (7): AsrAssets, findFile(), isExecutable(), run(), FetchFn, onMac(), onWindows()

### Community 43 - "prompt.ts"
Cohesion: 0.15
Nodes (16): BUDGETS, buildPrompt(), BuiltPrompt, DEFENSE_PRESETS, fence(), FORMAT, LANG_NAME, NOT_IN_CV (+8 more)

### Community 44 - "lockdown.test.ts"
Cohesion: 0.19
Nodes (11): bypassProxyForLoopback(), DEBUG_SWITCHES, forbiddenSwitch(), ignoreDevServer(), LAUNCHER_SWITCHES, LockdownHost, released(), requireValidCertificates() (+3 more)

### Community 45 - "build"
Cohesion: 0.12
Nodes (15): build, afterPack, appId, asarUnpack, beforePack, directories, dmg, electronLanguages (+7 more)

### Community 46 - "devDependencies"
Cohesion: 0.12
Nodes (16): devDependencies, electron-builder@^26.18.0, react@^19.3.1, react-dom@^19.3.1, @types/node@^24.19.2, @types/react@^19.3.0, @types/react-dom@^19.3.0, typescript@^5.9.3 (+8 more)

### Community 47 - "png.ts"
Cohesion: 0.20
Nodes (12): trayImage(), appIcon(), dmin(), chunk(), crc32(), CRC_TABLE, makeIco(), makePng() (+4 more)

### Community 48 - "pdf-fallback.test.ts"
Cohesion: 0.17
Nodes (9): extractText(), importDoc(), bitmapFontPdf(), obj(), stream(), blocked, M, printed (+1 more)

### Community 49 - "asr/manager.ts"
Cohesion: 0.18
Nodes (12): AsrBackend, BINARIES, MAC_BIN_DIRS, MAC_INSTALL_HINT, ModelAsset, MODELS, Progress, AsrConfig (+4 more)

### Community 50 - "session/manager.ts"
Cohesion: 0.26
Nodes (8): AnswerBoard, Decision, emptySnapshot(), Inflight, off(), AnswerEvent, AnswerKind, StatusMsg

### Community 51 - "whisper-spawn.test.ts"
Cohesion: 0.16
Nodes (6): dir, exe(), fake, live(), manager(), Proc

### Community 52 - "audio.test.ts"
Cohesion: 0.14
Nodes (6): opts, stream(), { build, productName }, { manifest, installedFiles }, nsh, ROOT

### Community 53 - "QuestionEvent"
Cohesion: 0.27
Nodes (6): PromptInput, TelegramDeps, ChatImage, QuestionEvent, QuestionTrigger, ScreenTask

### Community 54 - "guard.ts"
Cohesion: 0.20
Nodes (6): BlockedListener, checkEndpoint(), isLoopbackUrl(), NetGuard, UrlCheck, AppError

### Community 55 - "Picker.tsx"
Cohesion: 0.20
Nodes (8): barPos(), holePath(), LANGS, norm(), Picker(), move(), Rect, rectStyle()

### Community 56 - "scripts"
Cohesion: 0.15
Nodes (13): scripts, build, dev, dist, dist:dir, dist:mac, dist:qa, icon (+5 more)

### Community 57 - "SecretStore"
Cohesion: 0.28
Nodes (4): registerSecret(), unregisterSecret(), Cipher, SecretStore

### Community 58 - "settings.ts"
Cohesion: 0.27
Nodes (8): deepMerge(), readJson(), writeJson(), migrateAccelerator(), MODIFIER_ALIASES, normalizeAccelerator(), SHORTCUT_LABEL, DeepPartial

### Community 59 - "vad.test.ts"
Cohesion: 0.30
Nodes (8): Utterance, VadConfig, live(), phrase(), feed(), run(), silence(), speech()

### Community 60 - "WhisperSidecar"
Cohesion: 0.24
Nodes (6): requestTimeoutMs(), connectionLost(), encodeWav(), failure(), WhisperResult, WhisperSidecar

### Community 61 - "nsis"
Cohesion: 0.20
Nodes (10): nsis, allowToChangeInstallationDirectory, artifactName, createDesktopShortcut, deleteAppDataOnUninstall, include, oneClick, perMachine (+2 more)

### Community 62 - "qa-build.test.ts"
Cohesion: 0.29
Nodes (7): inside(), qaDataDir(), QaStart, real(), pkg, qa, ROOT

### Community 63 - "Ocr"
Cohesion: 0.24
Nodes (3): DiagDeps, Ocr, Worker

### Community 64 - "coordinator.ts"
Cohesion: 0.24
Nodes (8): CoordinatorOptions, DEFAULT_COORDINATOR, Tracked, Utterance, isExpandRequest(), normalize(), similarity(), trigrams()

### Community 65 - "providers.test.ts"
Cohesion: 0.22
Nodes (9): adapter(), guard, lastBody, lastHeaders, Mode, noSleep, reply(), req (+1 more)

### Community 66 - "silero.ts"
Cohesion: 0.28
Nodes (4): onnxruntime-node@^1.31.1, onnxruntime-node, Ort, SileroGate

### Community 69 - "coordinator.test.ts"
Cohesion: 0.43
Nodes (7): answered(), asked(), coord(), cut(), hear(), u(), id()

### Community 70 - "electron"
Cohesion: 0.29
Nodes (4): electron@45.1.0, electron, api, KmBridge

### Community 71 - "electron.vite.config.ts"
Cohesion: 0.33
Nodes (5): alias, electron-vite@^6.0.0, @vitejs/plugin-react@^6.1.2, electron-vite, @vitejs/plugin-react

### Community 72 - "electronFuses"
Cohesion: 0.33
Nodes (6): electronFuses, enableEmbeddedAsarIntegrityValidation, enableNodeCliInspectArguments, enableNodeOptionsEnvironmentVariable, onlyLoadAppFromAsar, runAsNode

### Community 73 - "win"
Cohesion: 0.33
Nodes (6): win, executableName, extraResources, files, icon, target

### Community 74 - "after-pack.cjs"
Cohesion: 0.33
Nodes (3): ADDED, { dirname, join }, { mkdirSync, readdirSync, writeFileSync }

### Community 75 - "presets.ts"
Cohesion: 0.33
Nodes (5): scanProjectDir(), walk(), PresetInfo, PRESETS, ProviderProtocol

## Knowledge Gaps
- **1 isolated node(s):** `RFC-9110`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 543 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **6 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `t()` connect `t` to `manager.test.ts`, `importers.ts`, `main/index.ts`, `bridge.ts`, `audio/loopback.ts`, `Overlay.tsx`, `audio.ts`, `App.tsx`, `preflight.ts`, `SessionManager`, `vitest`, `adapter.ts`, `registry.ts`, `AsrManager`, `SettingsPage.tsx`, `i18n/index.ts`, `redact.ts`, `errors.ts`, `import-errors.test.ts`, `mac-media.test.ts`, `.request`, `asr-manager.test.ts`, `runner.ts`, `whisper.ts`, `windows.ts`, `AsrAssets`, `pdf-fallback.test.ts`, `asr/manager.ts`, `session/manager.ts`, `QuestionEvent`, `guard.ts`, `Picker.tsx`, `SecretStore`, `Ocr`, `silero.ts`?**
  _High betweenness centrality (0.111) - this node is a cross-community bridge._
- **Are the 6 inferred relationships involving `registerIpc()` (e.g. with `.devices()` and `.stop()`) actually correct?**
  _`registerIpc()` has 6 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-9110` to the rest of the system?**
  _1 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `manager.test.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.05764145954521417 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `vitest` to `manager.test.ts`, `importers.ts`, `audio/loopback.ts`, `Overlay.tsx`, `preflight.ts`, `SettingsPage.tsx`, `i18n/index.ts`, `redact.ts`, `audio-fallback.test.ts`, `errors.ts`, `import-errors.test.ts`, `mac-media.test.ts`, `asr-manager.test.ts`, `runner.ts`, `whisper.ts`, `settle.ts`, `package.json`, `lockdown.test.ts`, `devDependencies`, `pdf-fallback.test.ts`, `whisper-spawn.test.ts`, `audio.test.ts`, `settings.ts`, `vad.test.ts`, `qa-build.test.ts`, `providers.test.ts`, `coordinator.test.ts`?**
  _High betweenness centrality (0.098) - this node is a cross-community bridge._
- **Should `importers.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.0632996632996633 - nodes in this community are weakly interconnected._
- **Why does `build` connect `build` to `package.json`, `electronFuses`, `mac`, `win`, `after-pack.cjs`, `nsis`?**
  _High betweenness centrality (0.089) - this node is a cross-community bridge._