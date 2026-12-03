# Graph Report - pragma  (2026-12-03)

## Corpus Check
- 161 files · ~150,426 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: (none) 3, .nsh 2, .plist 1)

## Summary
- 1823 nodes · 4762 edges · 83 communities (74 shown, 9 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 208 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Community Hubs (Navigation)
- Community 0
- Community 1
- Community 2
- Community 3
- Community 4
- Community 5
- Community 6
- Community 7
- Community 8
- Community 9
- Community 10
- Community 11
- Community 12
- Community 13
- Community 14
- Community 15
- Community 16
- Community 17
- Community 18
- Community 19
- Community 20
- Community 21
- Community 22
- Community 23
- Community 24
- Community 25
- Community 26
- Community 27
- Community 28
- Community 29
- Community 30
- Community 31
- Community 32
- Community 33
- Community 34
- Community 35
- Community 36
- Community 37
- Community 38
- Community 39
- Community 40
- Community 41
- Community 42
- Community 43
- Community 44
- Community 45
- Community 46
- Community 47
- Community 48
- Community 49
- Community 50
- Community 51
- Community 52
- Community 53
- Community 54
- Community 55
- Community 56
- Community 57
- Community 58
- Community 59
- Community 60
- Community 61
- Community 62
- Community 63
- Community 64
- Community 65
- Community 66
- Community 67
- Community 68
- Community 69
- Community 70
- Community 71
- Community 72
- Community 73
- Community 74
- Community 75
- Community 76
- Community 77
- Community 78
- Community 79
- Community 80
- Community 81
- Community 82

## God Nodes (most connected - your core abstractions)
1. `t()` - 170 edges
2. `SessionManager` - 65 edges
3. `registerIpc()` - 55 edges
4. `vitest` - 43 edges
5. `Db` - 41 edges
6. `QuestionCoordinator` - 35 edges
7. `tk()` - 35 edges
8. `AsrManager` - 34 edges
9. `Settings` - 29 edges
10. `Source` - 28 edges

## Surprising Connections (you probably didn't know these)
- `card()` --indirect_call--> `WaitingCard()`  [INFERRED]
  tests/waiting-card.test.ts → src/renderer/overlay/WaitingCard.tsx
- `setup()` --calls--> `AsrManager`  [EXTRACTED]
  tests/asr-manager.test.ts → src/main/asr/manager.ts
- `manager()` --calls--> `AsrManager`  [EXTRACTED]
  tests/whisper-spawn.test.ts → src/main/asr/manager.ts
- `block()` --indirect_call--> `Markdown()`  [INFERRED]
  tests/md.test.ts → src/renderer/lib/md.tsx
- `html()` --indirect_call--> `MarkdownInline()`  [INFERRED]
  tests/md.test.ts → src/renderer/lib/md.tsx

## Import Cycles
- None detected.

## Communities (83 total, 9 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.05
Nodes (12): Loopback, DeviceUnavailableException, IAudioCaptureClient, IAudioClient, IMMDevice, IMMDeviceCollection, IMMDeviceEnumerator, IPropertyStore (+4 more)

### Community 1 - "Community 1"
Cohesion: 0.05
Nodes (32): fallbackNotifier(), Sessions, BudgetManager, dayKey(), deepMerge(), readJson(), writeJson(), tMsg() (+24 more)

### Community 2 - "Community 2"
Cohesion: 0.07
Nodes (47): toTray(), Onboarding(), StepAsr(), StepAudio(), StepConsent(), StepLang(), StepModel(), StepProfile() (+39 more)

### Community 3 - "Community 3"
Cohesion: 0.09
Nodes (6): Joins, SessionDeps, SessionManager, ChatImage, ScreenTask, StatusMsg

### Community 4 - "Community 4"
Cohesion: 0.08
Nodes (40): CoordinatorOptions, Decision, mergeKind(), Tracked, Utterance, askBehindPleasantry(), askBesideCourtesy(), askBesidePlainCourtesy() (+32 more)

### Community 5 - "Community 5"
Cohesion: 0.08
Nodes (41): applySettings(), asrConfig(), broadcast(), correctTranscript(), dataDir, dataHome, db, emit() (+33 more)

### Community 6 - "Community 6"
Cohesion: 0.08
Nodes (25): BTN_ANSWER, BTN_MODEL, BTN_PAUSE, BTN_PROFILE, BTN_RESUME, BTN_SCREEN, BTN_STATUS, BTN_STOP (+17 more)

### Community 7 - "Community 7"
Cohesion: 0.09
Nodes (28): react-dom@^19.3.1, react-dom, blanksBefore(), bold(), bulletLines(), codeSpans(), limit(), Markdown() (+20 more)

### Community 8 - "Community 8"
Cohesion: 0.06
Nodes (39): runs-on, steps, timeout-minutes, GH_TOKEN, TAG, tag, jobs, build (+31 more)

### Community 9 - "Community 9"
Cohesion: 0.09
Nodes (26): docxText(), extract(), ExtractFailure, OLE, pdfPages(), reasonOf(), Refusal, CODE_EXTS (+18 more)

### Community 10 - "Community 10"
Cohesion: 0.14
Nodes (18): AdapterDeps, joinUrl(), ProviderAdapter, AnthropicAdapter, rejectsParam(), GeminiAdapter, send(), Thinking (+10 more)

### Community 11 - "Community 11"
Cohesion: 0.09
Nodes (21): vitest, inside(), qaDataDir(), QaStart, real(), ROOT, { build, productName }, { manifest, installedFiles } (+13 more)

### Community 12 - "Community 12"
Cohesion: 0.12
Nodes (25): BudgetDecision, BudgetDeps, detectLang(), Bm25Index, Chunk, chunkText(), CodeSliceResult, detectBlockLabel() (+17 more)

### Community 13 - "Community 13"
Cohesion: 0.09
Nodes (20): alias, buildTag(), canBindLoopback(), checkEnvironment(), checkServer(), CheckState, cpuFeatures(), MSG (+12 more)

### Community 14 - "Community 14"
Cohesion: 0.09
Nodes (25): AudioCapture, CancelledError, CaptureOptions, Channel, CUT_LIMIT_MS, CUT_PAUSE_FRAMES, Ended, HANGOVER_FRAMES (+17 more)

### Community 15 - "Community 15"
Cohesion: 0.08
Nodes (34): ROLE_LABEL, CaptureMsg, km, PresetInfo, ProviderTestReport, ActiveQuestion, AnswerStatus, AnswerStyle (+26 more)

### Community 16 - "Community 16"
Cohesion: 0.07
Nodes (34): runs-on, steps, timeout-minutes, cancel-in-progress, group, GH_TOKEN, TAG, jobs (+26 more)

### Community 18 - "Community 18"
Cohesion: 0.16
Nodes (20): react, TelegramDeps, App(), Ctx, Page, History(), Home(), Live() (+12 more)

### Community 19 - "Community 19"
Cohesion: 0.12
Nodes (6): QuestionCoordinator, Classification, Candidate, QuestionEvent, QuestionTrigger, UtteranceKind

### Community 20 - "Community 20"
Cohesion: 0.12
Nodes (24): AsrJob, AsrManagerOptions, LANGS, MAX_BACKLOG_MS, applyVocabulary(), buildWhisperPrompt(), cleanVocabularyTerms(), connectionLost() (+16 more)

### Community 21 - "Community 21"
Cohesion: 0.11
Nodes (19): DiagnosticsTab(), shortcutProblem(), ShortcutsTab(), TABS, UsageTab(), Section(), isMac, MAC_SYMBOLS (+11 more)

### Community 22 - "Community 22"
Cohesion: 0.10
Nodes (19): ProbeResult, EARLY_ENDS, HELPER_RESTARTS, STABLE_MS, HelperFailure, createMediaStreamSource(), DEVICES, getDisplayMedia (+11 more)

### Community 23 - "Community 23"
Cohesion: 0.12
Nodes (13): electron, captureAutoScreenContext(), CaptureContext, captureScreenSync(), ensureOcrInstalled(), grabDisplayThumbnail(), SCREEN_DENIED, LANGS (+5 more)

### Community 24 - "Community 24"
Cohesion: 0.14
Nodes (12): decodeConsole(), exec, LoopbackError, NativeLoopback, OEM_LABELS, oemCodePage(), scrubPaths(), PlaybackDevice (+4 more)

### Community 25 - "Community 25"
Cohesion: 0.13
Nodes (14): AsrAssets, BINARIES, findFile(), isExecutable(), MAC_BIN_DIRS, MAC_INSTALL_HINT, ModelAsset, MODELS (+6 more)

### Community 26 - "Community 26"
Cohesion: 0.14
Nodes (14): ExtractJob, ExtractResult, extractInProcess(), memoryMb(), extractIsolated(), ImportChild, IsolateOptions, live (+6 more)

### Community 27 - "Community 27"
Cohesion: 0.11
Nodes (21): BUDGETS, buildPrompt(), BuiltPrompt, DEFENSE_PRESETS, fence(), FORMAT, LANG_NAME, NOT_IN_CV (+13 more)

### Community 28 - "Community 28"
Cohesion: 0.21
Nodes (3): AsrEvents, AsrManager, AsrStatus

### Community 29 - "Community 29"
Cohesion: 0.13
Nodes (9): CUT_ACK_MS, SETTLE_MS, SettleDeps, SpeechSettler, run(), within(), CutWhen, Source (+1 more)

### Community 30 - "Community 30"
Cohesion: 0.24
Nodes (9): findNodeBinary(), findNpmCli(), findNpmCommand(), fmtElapsed(), OmniRouteManager, refreshProgress(), runNpmInstall(), safePort() (+1 more)

### Community 31 - "Community 31"
Cohesion: 0.15
Nodes (15): RFC-9110, BlockedListener, ProviderError, UrlCheck, mapError(), appError(), extractMessage(), fromHttp() (+7 more)

### Community 32 - "Community 32"
Cohesion: 0.09
Nodes (21): runs-on, steps, timeout-minutes, jobs, build, name, on, workflow_dispatch (+13 more)

### Community 33 - "Community 33"
Cohesion: 0.15
Nodes (19): ensureHighPerformanceGpu(), afterStart(), captureAndAnswerWithScreen(), panic(), quickSnapScreen(), refreshTray(), registerIpc(), resumeSession() (+11 more)

### Community 34 - "Community 34"
Cohesion: 0.23
Nodes (8): ROLE_LABEL, runDiagnostics(), isLoopbackUrl(), toAppError(), isLocalTarget(), ProviderRegistry, ResolvedTarget, ModelRole

### Community 35 - "Community 35"
Cohesion: 0.18
Nodes (16): lockDownSessions(), ensureMicrophone(), isMac(), mediaAccess(), openPrivacyPane(), PANES, screenSources(), MAC_AUDIO_HINT (+8 more)

### Community 36 - "Community 36"
Cohesion: 0.10
Nodes (20): env, runs-on, steps, strategy, ELECTRON_SKIP_BINARY_DOWNLOAD, jobs, check, os (+12 more)

### Community 37 - "Community 37"
Cohesion: 0.10
Nodes (9): requestTimeoutMs(), CFG, failing(), FakeSidecar, gate(), hangs(), isWarmup(), servers (+1 more)

### Community 38 - "Community 38"
Cohesion: 0.13
Nodes (19): author, dependencies, @anthropic-ai/sdk@^1.3.0, electron-updater@^6.8.11, mammoth@^1.13.0, pdfjs-dist@^6.5.438, tesseract.js@^7.0.0, description (+11 more)

### Community 39 - "Community 39"
Cohesion: 0.10
Nodes (20): devDependencies, electron@45.1.0, electron-builder@^26.18.0, electron-vite@^6.0.0, react@^19.3.1, @types/node@^24.19.2, @types/react@^19.3.0, @types/react-dom@^19.3.0 (+12 more)

### Community 40 - "Community 40"
Cohesion: 0.18
Nodes (14): EnvFacts, exportSession(), KIND, Row, ts(), buildReport(), ReportInput, known (+6 more)

### Community 41 - "Community 41"
Cohesion: 0.17
Nodes (15): applyWindowProtection(), beginRegion(), DEFAULT_SETTINGS, attachContextMenu(), createDashboard(), createOverlay(), createPicker(), defaultOverlayBounds() (+7 more)

### Community 42 - "Community 42"
Cohesion: 0.15
Nodes (11): isRetryable(), estimateTokens(), RunCallbacks, RunOptions, RunResult, runStream(), tailPrefix(), ThinkFilter (+3 more)

### Community 43 - "Community 43"
Cohesion: 0.19
Nodes (11): AnswerBoard, Inflight, AnswerEvent, AnswerKind, answered(), asked(), coord(), cut() (+3 more)

### Community 44 - "Community 44"
Cohesion: 0.11
Nodes (18): compilerOptions, baseUrl, esModuleInterop, isolatedModules, jsx, lib, module, moduleResolution (+10 more)

### Community 45 - "Community 45"
Cohesion: 0.19
Nodes (11): bypassProxyForLoopback(), DEBUG_SWITCHES, forbiddenSwitch(), ignoreDevServer(), LAUNCHER_SWITCHES, LockdownHost, released(), requireValidCertificates() (+3 more)

### Community 47 - "Community 47"
Cohesion: 0.22
Nodes (3): freePort(), spawnFailure(), WhisperSidecar

### Community 48 - "Community 48"
Cohesion: 0.19
Nodes (11): KIND_LABEL, PRESET_LABEL, STYLE_LABEL, COLUMN, LOCALE, locale(), UI_LANG_NAMES, UI_LANGS (+3 more)

### Community 49 - "Community 49"
Cohesion: 0.19
Nodes (10): PickerInit, barPos(), holePath(), LANGS, norm(), Picker(), move(), Rect (+2 more)

### Community 50 - "Community 50"
Cohesion: 0.24
Nodes (3): CaptureController, outputSignature(), vadConfig()

### Community 51 - "Community 51"
Cohesion: 0.16
Nodes (5): onnxruntime-node@^1.31.1, onnxruntime-node, Ort, SileroGate, FetchFn

### Community 52 - "Community 52"
Cohesion: 0.22
Nodes (10): appIcon(), dmin(), chunk(), crc32(), CRC_TABLE, makeIco(), makePng(), Pixel (+2 more)

### Community 53 - "Community 53"
Cohesion: 0.24
Nodes (12): applyProtection(), clearOverlayAutoHide(), ensureOverlay(), scheduleOverlayAutoHide(), showOverlay(), toggleOverlay(), PresetInfo, PRESETS (+4 more)

### Community 54 - "Community 54"
Cohesion: 0.29
Nodes (4): registerSecret(), unregisterSecret(), Cipher, SecretStore

### Community 55 - "Community 55"
Cohesion: 0.22
Nodes (9): makePdf(), objKey(), stream(), md5(), PAD, padPw(), PdfOptions, rc4() (+1 more)

### Community 56 - "Community 56"
Cohesion: 0.15
Nodes (13): mac, asarUnpack, category, entitlements, entitlementsInherit, files, hardenedRuntime, icon (+5 more)

### Community 57 - "Community 57"
Cohesion: 0.15
Nodes (13): scripts, build, dev, dist, dist:dir, dist:mac, dist:qa, icon (+5 more)

### Community 58 - "Community 58"
Cohesion: 0.20
Nodes (10): createAdapter(), adapter(), guard, lastBody, lastHeaders, Mode, noSleep, reply() (+2 more)

### Community 59 - "Community 59"
Cohesion: 0.30
Nodes (8): Utterance, VadConfig, live(), phrase(), feed(), run(), silence(), speech()

### Community 60 - "Community 60"
Cohesion: 0.18
Nodes (10): build, afterPack, appId, asarUnpack, beforePack, electronLanguages, extraResources, files (+2 more)

### Community 61 - "Community 61"
Cohesion: 0.18
Nodes (10): Pragma, Встановлення, Гарячі клавіші (за замовчуванням), Крок 1. Додайте API-ключ або локальну модель, Крок 2. Налаштуйте предмет (Профіль), Крок 3. Завантажте локальне розпізнавання мовлення, Крок 4 (за бажанням). Підключіть Telegram-пульт, Локальна розробка та збірка (+2 more)

### Community 62 - "Community 62"
Cohesion: 0.20
Nodes (6): dir, exe(), fake, live(), manager(), Proc

### Community 63 - "Community 63"
Cohesion: 0.25
Nodes (9): TestResult, ProviderTestReport, RED_PNG, autoPickRoles(), handleSaved(), setPrimaryProvider(), DEEP_MODELS, FAST_MODELS (+1 more)

### Community 64 - "Community 64"
Cohesion: 0.27
Nodes (3): proceed(), SpeechWait, SetupOpts

### Community 66 - "Community 66"
Cohesion: 0.35
Nodes (9): AutoScrollMode, extractItemFeatures(), extractSpokenTail(), ItemFeatures, matchScreenLine(), matchSpokenLine(), normalizeWords(), stemMatches() (+1 more)

### Community 67 - "Community 67"
Cohesion: 0.24
Nodes (8): DICT, detectUiLang(), NOT_UI, ROOT, runsAtImport(), Scan, scan(), sources()

### Community 68 - "Community 68"
Cohesion: 0.20
Nodes (10): nsis, allowToChangeInstallationDirectory, artifactName, createDesktopShortcut, deleteAppDataOnUninstall, include, oneClick, perMachine (+2 more)

### Community 70 - "Community 70"
Cohesion: 0.25
Nodes (6): { join }, { readFileSync }, build(), { execFileSync }, { join }, { mkdirSync }

### Community 73 - "Community 73"
Cohesion: 0.33
Nodes (6): electronFuses, enableEmbeddedAsarIntegrityValidation, enableNodeCliInspectArguments, enableNodeOptionsEnvironmentVariable, onlyLoadAppFromAsar, runAsNode

### Community 74 - "Community 74"
Cohesion: 0.33
Nodes (6): win, executableName, extraResources, files, icon, target

### Community 75 - "Community 75"
Cohesion: 0.33
Nodes (3): ADDED, { dirname, join }, { mkdirSync, readdirSync, writeFileSync }

### Community 76 - "Community 76"
Cohesion: 0.40
Nodes (5): DEFAULT_COORDINATOR, emptySnapshot(), card(), HEARD, scene()

### Community 78 - "Community 78"
Cohesion: 0.50
Nodes (4): NSAudioCaptureUsageDescription, NSMicrophoneUsageDescription, NSScreenCaptureUsageDescription, extendInfo

### Community 80 - "Community 80"
Cohesion: 0.67
Nodes (3): directories, buildResources, output

### Community 81 - "Community 81"
Cohesion: 0.67
Nodes (3): dmg, artifactName, writeUpdateInfo

## Knowledge Gaps
- **1 isolated node(s):** `RFC-9110`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 585 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `t()` connect `Community 2` to `Community 1`, `Community 3`, `Community 4`, `Community 5`, `Community 6`, `Community 7`, `Community 9`, `Community 10`, `Community 12`, `Community 13`, `Community 14`, `Community 15`, `Community 18`, `Community 20`, `Community 21`, `Community 23`, `Community 24`, `Community 25`, `Community 27`, `Community 28`, `Community 30`, `Community 31`, `Community 33`, `Community 34`, `Community 35`, `Community 37`, `Community 40`, `Community 41`, `Community 42`, `Community 47`, `Community 48`, `Community 49`, `Community 51`, `Community 53`, `Community 54`, `Community 55`, `Community 63`, `Community 65`, `Community 67`, `Community 72`, `Community 76`?**
  _High betweenness centrality (0.160) - this node is a cross-community bridge._
- **Are the 6 inferred relationships involving `registerIpc()` (e.g. with `.devices()` and `.stop()`) actually correct?**
  _`registerIpc()` has 6 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-9110` to the rest of the system?**
  _1 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.054987212276214836 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `Community 11` to `Community 1`, `Community 7`, `Community 9`, `Community 10`, `Community 12`, `Community 13`, `Community 14`, `Community 20`, `Community 21`, `Community 22`, `Community 24`, `Community 26`, `Community 29`, `Community 31`, `Community 35`, `Community 37`, `Community 38`, `Community 39`, `Community 40`, `Community 41`, `Community 43`, `Community 45`, `Community 55`, `Community 58`, `Community 59`, `Community 62`, `Community 66`, `Community 67`, `Community 76`?**
  _High betweenness centrality (0.087) - this node is a cross-community bridge._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.05432692307692308 - nodes in this community are weakly interconnected._
- **Why does `build` connect `Community 60` to `Community 68`, `Community 38`, `Community 73`, `Community 74`, `Community 75`, `Community 80`, `Community 81`, `Community 56`?**
  _High betweenness centrality (0.042) - this node is a cross-community bridge._