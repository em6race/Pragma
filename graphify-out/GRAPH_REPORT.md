# Graph Report - pragma  (2026-12-04)

## Corpus Check
- 163 files · ~152,932 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 8 file(s) not represented in the graph (top: (none) 3, .nsh 2, .plist 1)

## Summary
- 1831 nodes · 4790 edges · 84 communities (75 shown, 9 thin omitted)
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
- Community 83

## God Nodes (most connected - your core abstractions)
1. `t()` - 171 edges
2. `SessionManager` - 66 edges
3. `registerIpc()` - 55 edges
4. `vitest` - 43 edges
5. `Db` - 42 edges
6. `QuestionCoordinator` - 35 edges
7. `tk()` - 35 edges
8. `AsrManager` - 34 edges
9. `Settings` - 29 edges
10. `Source` - 28 edges

## Surprising Connections (you probably didn't know these)
- `setup()` --calls--> `AsrManager`  [EXTRACTED]
  tests/asr-manager.test.ts → src/main/asr/manager.ts
- `manager()` --calls--> `AsrManager`  [EXTRACTED]
  tests/whisper-spawn.test.ts → src/main/asr/manager.ts
- `importDoc()` --indirect_call--> `extract()`  [INFERRED]
  tests/helpers/import.ts → src/main/context/extract.ts
- `ask()` --calls--> `runStream()`  [EXTRACTED]
  tests/gemini.test.ts → src/main/providers/runner.ts
- `block()` --indirect_call--> `Markdown()`  [INFERRED]
  tests/md.test.ts → src/renderer/lib/md.tsx

## Import Cycles
- None detected.

## Communities (84 total, 9 thin omitted)

### Community 0 - "Community 0"
Cohesion: 0.05
Nodes (12): Loopback, DeviceUnavailableException, IAudioCaptureClient, IAudioClient, IMMDevice, IMMDeviceCollection, IMMDeviceEnumerator, IPropertyStore (+4 more)

### Community 1 - "Community 1"
Cohesion: 0.08
Nodes (61): ensureHighPerformanceGpu(), afterStart(), applyProtection(), applySettings(), applyWindowProtection(), asrConfig(), beginRegion(), broadcast() (+53 more)

### Community 2 - "Community 2"
Cohesion: 0.06
Nodes (29): fallbackNotifier(), Sessions, BudgetDecision, BudgetDeps, BudgetManager, dayKey(), DEVICE_LOST_NOTICE, LOOPBACK_REASON (+21 more)

### Community 3 - "Community 3"
Cohesion: 0.09
Nodes (45): StepAudio(), AsrInstaller(), AudioTab(), DeviceSettings(), MAC_ASR_OPTIONS, MacPermissions(), PANE_LABEL, PlaybackDeviceSelect() (+37 more)

### Community 4 - "Community 4"
Cohesion: 0.12
Nodes (3): SessionManager, tMsg(), StatusMsg

### Community 5 - "Community 5"
Cohesion: 0.07
Nodes (24): canBindLoopback(), CheckState, cpuFeatures(), MSG, parseCpuProbe(), PreflightError, PreflightIssue, runServerHelp() (+16 more)

### Community 6 - "Community 6"
Cohesion: 0.08
Nodes (25): BTN_ANSWER, BTN_MODEL, BTN_PAUSE, BTN_PROFILE, BTN_RESUME, BTN_SCREEN, BTN_STATUS, BTN_STOP (+17 more)

### Community 7 - "Community 7"
Cohesion: 0.06
Nodes (39): runs-on, steps, timeout-minutes, GH_TOKEN, TAG, tag, jobs, build (+31 more)

### Community 8 - "Community 8"
Cohesion: 0.09
Nodes (15): CoordinatorOptions, Decision, DEFAULT_COORDINATOR, Joins, mergeKind(), QuestionCoordinator, Tracked, Utterance (+7 more)

### Community 9 - "Community 9"
Cohesion: 0.10
Nodes (21): EnvFacts, chunkText(), exportSession(), KIND, Row, ts(), buildReport(), ReportInput (+13 more)

### Community 10 - "Community 10"
Cohesion: 0.11
Nodes (26): Bm25Index, Chunk, chunkSourceLines(), CodeSliceResult, detectBlockLabel(), editDist(), extractCodeSlice(), extractFunctionBlock() (+18 more)

### Community 11 - "Community 11"
Cohesion: 0.07
Nodes (34): runs-on, steps, timeout-minutes, cancel-in-progress, group, GH_TOKEN, TAG, jobs (+26 more)

### Community 12 - "Community 12"
Cohesion: 0.09
Nodes (18): vitest, ADDED, { dirname, join }, { mkdirSync, readdirSync, writeFileSync }, inside(), qaDataDir(), QaStart, real() (+10 more)

### Community 13 - "Community 13"
Cohesion: 0.15
Nodes (6): AsrEvents, AsrManager, failure(), WhisperResult, WhisperSidecar, AsrStatus

### Community 14 - "Community 14"
Cohesion: 0.15
Nodes (15): AdapterDeps, joinUrl(), ProviderAdapter, AnthropicAdapter, rejectsParam(), Thinking, OpenAiAdapter, OPTIONAL_PARAMS (+7 more)

### Community 15 - "Community 15"
Cohesion: 0.09
Nodes (24): AudioCapture, CancelledError, CaptureOptions, Channel, CUT_LIMIT_MS, CUT_PAUSE_FRAMES, Ended, HANGOVER_FRAMES (+16 more)

### Community 16 - "Community 16"
Cohesion: 0.09
Nodes (33): askBehindPleasantry(), askBesideCourtesy(), askBesidePlainCourtesy(), asks(), CALLED, classify(), CODING, COURTESY (+25 more)

### Community 17 - "Community 17"
Cohesion: 0.09
Nodes (3): Db, KnowledgeDoc, SessionSummary

### Community 18 - "Community 18"
Cohesion: 0.11
Nodes (25): AsrJob, AsrManagerOptions, LANGS, MAX_BACKLOG_MS, applyVocabulary(), buildWhisperPrompt(), cleanVocabularyTerms(), connectionLost() (+17 more)

### Community 19 - "Community 19"
Cohesion: 0.15
Nodes (16): DiagDeps, ROLE_LABEL, runDiagnostics(), isLoopbackUrl(), TestResult, toAppError(), isLocalTarget(), ProviderRegistry (+8 more)

### Community 20 - "Community 20"
Cohesion: 0.12
Nodes (16): AsrAssets, BINARIES, findFile(), isExecutable(), MAC_BIN_DIRS, MAC_INSTALL_HINT, ModelAsset, MODELS (+8 more)

### Community 21 - "Community 21"
Cohesion: 0.10
Nodes (3): UpdaterManager, Bridge, UpdateStatus

### Community 22 - "Community 22"
Cohesion: 0.14
Nodes (20): bulletLines(), AutoScrollMode, extractItemFeatures(), extractSpokenTail(), ItemFeatures, matchScreenLine(), matchSpokenLine(), normalizeWords() (+12 more)

### Community 23 - "Community 23"
Cohesion: 0.12
Nodes (16): Onboarding(), StepAsr(), StepConsent(), StepLang(), StepModel(), StepProfile(), STEPS, StepTest() (+8 more)

### Community 24 - "Community 24"
Cohesion: 0.16
Nodes (17): react, Live(), Prov(), blanksBefore(), bold(), codeSpans(), limit(), Markdown() (+9 more)

### Community 25 - "Community 25"
Cohesion: 0.09
Nodes (23): PresetInfo, PRESETS, ActiveQuestion, AnswerStatus, AnswerStyle, AsrInstallResult, AsrPreflightIssue, CodeWalkProgress (+15 more)

### Community 26 - "Community 26"
Cohesion: 0.17
Nodes (14): App(), Page, History(), Home(), ProfilePage(), reindexDir(), fmtDate(), Status() (+6 more)

### Community 27 - "Community 27"
Cohesion: 0.10
Nodes (17): EARLY_ENDS, HELPER_RESTARTS, STABLE_MS, createMediaStreamSource(), DEVICES, getDisplayMedia, HELPER_FAILURES, helperStart (+9 more)

### Community 28 - "Community 28"
Cohesion: 0.13
Nodes (17): RFC-9110, BlockedListener, ProviderError, UrlCheck, mapError(), appError(), extractMessage(), fromHttp() (+9 more)

### Community 29 - "Community 29"
Cohesion: 0.13
Nodes (14): ExtractFailure, ExtractResult, extractInProcess(), memoryMb(), extractIsolated(), ImportChild, IsolateOptions, live (+6 more)

### Community 30 - "Community 30"
Cohesion: 0.12
Nodes (22): BUDGETS, buildPrompt(), BuiltPrompt, DEFENSE_PRESETS, detectLang(), fence(), FORMAT, LANG_NAME (+14 more)

### Community 31 - "Community 31"
Cohesion: 0.15
Nodes (13): electron, captureAutoScreenContext(), CaptureContext, captureDisplayPng(), captureScreenSync(), ensureOcrInstalled(), grabDisplayThumbnail(), SCREEN_DENIED (+5 more)

### Community 32 - "Community 32"
Cohesion: 0.24
Nodes (9): findNodeBinary(), findNpmCli(), findNpmCommand(), fmtElapsed(), OmniRouteManager, refreshProgress(), runNpmInstall(), safePort() (+1 more)

### Community 33 - "Community 33"
Cohesion: 0.09
Nodes (21): runs-on, steps, timeout-minutes, jobs, build, name, on, workflow_dispatch (+13 more)

### Community 34 - "Community 34"
Cohesion: 0.13
Nodes (15): CODE_EXTS, CODE_NAMES, Extract, failureText(), fromPages(), htmlToText(), IGNORE_DIRS, ImportedDocument (+7 more)

### Community 35 - "Community 35"
Cohesion: 0.10
Nodes (20): env, runs-on, steps, strategy, ELECTRON_SKIP_BINARY_DOWNLOAD, jobs, check, os (+12 more)

### Community 36 - "Community 36"
Cohesion: 0.20
Nodes (7): CaptureController, openStream(), outputSignature(), remoteError(), vadConfig(), tk(), Source

### Community 37 - "Community 37"
Cohesion: 0.10
Nodes (9): requestTimeoutMs(), CFG, failing(), FakeSidecar, gate(), hangs(), isWarmup(), servers (+1 more)

### Community 38 - "Community 38"
Cohesion: 0.14
Nodes (8): CUT_ACK_MS, SETTLE_MS, SettleDeps, SpeechSettler, run(), within(), CutWhen, setup()

### Community 39 - "Community 39"
Cohesion: 0.19
Nodes (11): AnswerBoard, Inflight, AnswerEvent, AnswerKind, answered(), asked(), coord(), cut() (+3 more)

### Community 40 - "Community 40"
Cohesion: 0.19
Nodes (17): Ctx, ROLE_LABEL, api, CaptureMsg, InitialState, isMac, PresetInfo, ProviderTestReport (+9 more)

### Community 41 - "Community 41"
Cohesion: 0.11
Nodes (18): compilerOptions, baseUrl, esModuleInterop, isolatedModules, jsx, lib, module, moduleResolution (+10 more)

### Community 42 - "Community 42"
Cohesion: 0.16
Nodes (11): react-dom, PickerInit, barPos(), holePath(), LANGS, norm(), Picker(), move() (+3 more)

### Community 43 - "Community 43"
Cohesion: 0.12
Nodes (16): build, afterPack, appId, asarUnpack, beforePack, directories, dmg, electronLanguages (+8 more)

### Community 44 - "Community 44"
Cohesion: 0.12
Nodes (17): mac, NSAudioCaptureUsageDescription, NSMicrophoneUsageDescription, NSScreenCaptureUsageDescription, asarUnpack, category, entitlements, entitlementsInherit (+9 more)

### Community 45 - "Community 45"
Cohesion: 0.12
Nodes (17): devDependencies, electron@45.1.0, electron-builder@^26.18.0, react@^19.3.1, react-dom@^19.3.1, @types/node@^24.19.2, @types/react@^19.3.0, @types/react-dom@^19.3.0 (+9 more)

### Community 46 - "Community 46"
Cohesion: 0.19
Nodes (11): bypassProxyForLoopback(), DEBUG_SWITCHES, forbiddenSwitch(), ignoreDevServer(), LAUNCHER_SWITCHES, LockdownHost, released(), requireValidCertificates() (+3 more)

### Community 47 - "Community 47"
Cohesion: 0.18
Nodes (10): deepMerge(), DEFAULT_SETTINGS, readJson(), writeJson(), migrateAccelerator(), MODIFIER_ALIASES, normalizeAccelerator(), SHORTCUT_LABEL (+2 more)

### Community 48 - "Community 48"
Cohesion: 0.18
Nodes (11): mammoth@^1.13.0, pdfjs-dist@^6.5.438, mammoth, pdfjs-dist, docxText(), extract(), ExtractJob, OLE (+3 more)

### Community 49 - "Community 49"
Cohesion: 0.15
Nodes (15): author, dependencies, @anthropic-ai/sdk@^1.3.0, electron-updater@^6.8.11, tesseract.js@^7.0.0, description, license, main (+7 more)

### Community 50 - "Community 50"
Cohesion: 0.22
Nodes (5): SessionDeps, buildSlicePrompt(), prepareWalkFromLine(), publish(), ChatImage

### Community 51 - "Community 51"
Cohesion: 0.17
Nodes (9): extractText(), importDoc(), bitmapFontPdf(), obj(), stream(), blocked, M, printed (+1 more)

### Community 52 - "Community 52"
Cohesion: 0.22
Nodes (11): appIcon(), dmin(), chunk(), crc32(), CRC_TABLE, makeIco(), makePng(), Pixel (+3 more)

### Community 53 - "Community 53"
Cohesion: 0.23
Nodes (10): WaitingCard(), COLUMN, LOCALE, locale(), UI_LANG_NAMES, UI_LANGS, AppSnapshot, UiLang (+2 more)

### Community 54 - "Community 54"
Cohesion: 0.16
Nodes (5): onnxruntime-node@^1.31.1, onnxruntime-node, Ort, SileroGate, FetchFn

### Community 55 - "Community 55"
Cohesion: 0.23
Nodes (8): isRetryable(), estimateTokens(), RunCallbacks, RunOptions, RunResult, runStream(), tailPrefix(), ThinkFilter

### Community 56 - "Community 56"
Cohesion: 0.19
Nodes (7): GeminiAdapter, send(), thinkingOptions(), Sent, server(), ask(), fetch()

### Community 57 - "Community 57"
Cohesion: 0.15
Nodes (13): scripts, build, dev, dist, dist:dir, dist:mac, dist:qa, icon (+5 more)

### Community 58 - "Community 58"
Cohesion: 0.18
Nodes (6): dir, exe(), fake, live(), manager(), Proc

### Community 59 - "Community 59"
Cohesion: 0.20
Nodes (10): createAdapter(), adapter(), guard, lastBody, lastHeaders, Mode, noSleep, reply() (+2 more)

### Community 60 - "Community 60"
Cohesion: 0.30
Nodes (8): Utterance, VadConfig, live(), phrase(), feed(), run(), silence(), speech()

### Community 61 - "Community 61"
Cohesion: 0.21
Nodes (7): MAC_AUDIO_HINT, MAC_MIC_HINT, MAC_SCREEN_HINT, MediaAccess, createMediaStreamSource(), electron, screens

### Community 62 - "Community 62"
Cohesion: 0.18
Nodes (10): Pragma, Встановлення, Гарячі клавіші (за замовчуванням), Крок 1. Додайте API-ключ або локальну модель, Крок 2. Налаштуйте предмет (Профіль), Крок 3. Завантажте локальне розпізнавання мовлення, Крок 4 (за бажанням). Підключіть Telegram-пульт, Локальна розробка та збірка (+2 more)

### Community 63 - "Community 63"
Cohesion: 0.24
Nodes (8): DICT, detectUiLang(), NOT_UI, ROOT, runsAtImport(), Scan, scan(), sources()

### Community 64 - "Community 64"
Cohesion: 0.29
Nodes (8): makePdf(), objKey(), stream(), md5(), PAD, padPw(), PdfOptions, rc4()

### Community 65 - "Community 65"
Cohesion: 0.20
Nodes (10): nsis, allowToChangeInstallationDirectory, artifactName, createDesktopShortcut, deleteAppDataOnUninstall, include, oneClick, perMachine (+2 more)

### Community 66 - "Community 66"
Cohesion: 0.36
Nodes (9): attachContextMenu(), createDashboard(), createOverlay(), createPicker(), defaultOverlayBounds(), load(), preload, sanitizeBounds() (+1 more)

### Community 67 - "Community 67"
Cohesion: 0.25
Nodes (6): { join }, { readFileSync }, build(), { execFileSync }, { join }, { mkdirSync }

### Community 68 - "Community 68"
Cohesion: 0.47
Nodes (8): lockDownSessions(), ensureMicrophone(), isMac(), mediaAccess(), openPrivacyPane(), PANES, screenSources(), PrivacyPane

### Community 72 - "Community 72"
Cohesion: 0.25
Nodes (6): alias, buildTag(), electron-vite@^6.0.0, @vitejs/plugin-react@^6.1.2, electron-vite, @vitejs/plugin-react

### Community 73 - "Community 73"
Cohesion: 0.32
Nodes (6): captureAndAnswerWithScreen(), quickSnapScreen(), screenCtx(), submitRegion(), voiceAndScreen(), dispatchScreenImage()

### Community 75 - "Community 75"
Cohesion: 0.43
Nodes (3): checkEnvironment(), checkServer(), PreflightDeps

### Community 76 - "Community 76"
Cohesion: 0.33
Nodes (4): MAC_SYMBOLS, NAMED, WIN_NAMES, load()

### Community 78 - "Community 78"
Cohesion: 0.33
Nodes (6): electronFuses, enableEmbeddedAsarIntegrityValidation, enableNodeCliInspectArguments, enableNodeOptionsEnvironmentVariable, onlyLoadAppFromAsar, runAsNode

### Community 79 - "Community 79"
Cohesion: 0.33
Nodes (6): win, executableName, extraResources, files, icon, target

## Knowledge Gaps
- **1 isolated node(s):** `RFC-9110`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 586 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **9 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `t()` connect `Community 3` to `Community 1`, `Community 2`, `Community 4`, `Community 5`, `Community 6`, `Community 9`, `Community 10`, `Community 13`, `Community 14`, `Community 15`, `Community 18`, `Community 19`, `Community 20`, `Community 21`, `Community 22`, `Community 23`, `Community 24`, `Community 26`, `Community 28`, `Community 31`, `Community 32`, `Community 34`, `Community 37`, `Community 40`, `Community 42`, `Community 50`, `Community 51`, `Community 53`, `Community 54`, `Community 55`, `Community 63`, `Community 66`, `Community 68`, `Community 73`, `Community 74`, `Community 75`, `Community 83`?**
  _High betweenness centrality (0.139) - this node is a cross-community bridge._
- **Are the 6 inferred relationships involving `registerIpc()` (e.g. with `.devices()` and `.stop()`) actually correct?**
  _`registerIpc()` has 6 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RFC-9110` to the rest of the system?**
  _1 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Community 0` be split into smaller, more focused modules?**
  _Cohesion score 0.054987212276214836 - nodes in this community are weakly interconnected._
- **Why does `vitest` connect `Community 12` to `Community 2`, `Community 5`, `Community 9`, `Community 10`, `Community 18`, `Community 20`, `Community 22`, `Community 24`, `Community 27`, `Community 28`, `Community 29`, `Community 34`, `Community 37`, `Community 38`, `Community 39`, `Community 45`, `Community 46`, `Community 47`, `Community 49`, `Community 51`, `Community 53`, `Community 56`, `Community 58`, `Community 59`, `Community 60`, `Community 61`, `Community 63`, `Community 76`, `Community 77`?**
  _High betweenness centrality (0.086) - this node is a cross-community bridge._
- **Should `Community 1` be split into smaller, more focused modules?**
  _Cohesion score 0.07740384615384616 - nodes in this community are weakly interconnected._
- **Why does `build` connect `Community 43` to `Community 65`, `Community 44`, `Community 12`, `Community 78`, `Community 79`, `Community 49`?**
  _High betweenness centrality (0.042) - this node is a cross-community bridge._