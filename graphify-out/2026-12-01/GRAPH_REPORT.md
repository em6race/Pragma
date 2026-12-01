# Graph Report - pragma  (2026-12-01)

## Corpus Check
- 53 files · ~34,578 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: .bat 2, .example 1, (none) 1)

## Summary
- 894 nodes · 2638 edges · 33 communities (26 shown, 7 thin omitted)
- Extraction: 86% EXTRACTED · 14% INFERRED · 0% AMBIGUOUS · INFERRED: 357 edges (avg confidence: 0.87)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `d03dd625`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- Docs and Dependencies Overview
- overlay.py
- llm.py
- capture.py
- SessionController
- bot.py
- PragmaTray
- importers.py
- main.py
- QuestionCoordinator
- dashboard.py
- test_storage_security.py
- PragmaDB
- AsrAssets
- adapters.py
- NetGuard
- DashboardWindow
- dataclasses
- whisper_sidecar.py
- StealthOverlay
- win32_utils.py
- config.py
- SettingsStore
- main
- RegionPickerOverlay
- WhisperSidecar
- test_providers_netguard.py
- ocr.py
- SileroGate
- io
- _UnavailableCipher
- _QtSignalBus

## God Nodes (most connected - your core abstractions)
1. `DashboardWindow` - 79 edges
2. `SessionController` - 51 edges
3. `PragmaDB` - 49 edges
4. `NetGuard` - 48 edges
5. `SettingsStore` - 38 edges
6. `main()` - 38 edges
7. `ProviderRegistry` - 32 edges
8. `SecretStore` - 31 edges
9. `StealthOverlay` - 30 edges
10. `run_stream()` - 28 edges

## Surprising Connections (you probably didn't know these)
- `TelegramBridge` --uses--> `AppSnapshot`  [INFERRED]
  bot.py → session/controller.py
- `TelegramBridge` --uses--> `SessionController`  [INFERRED]
  bot.py → session/controller.py
- `StealthOverlay` --uses--> `AnswerState`  [INFERRED]
  overlay.py → session/controller.py
- `main()` --uses--> `AppSnapshot`  [INFERRED]
  main.py → session/controller.py
- `StealthOverlay` --uses--> `AppSnapshot`  [INFERRED]
  overlay.py → session/controller.py

## Import Cycles
- None detected.

## Hyperedges (group relationships)
- **Multi-Model AI Fallback Providers** — readme_multi_model_fallback, readme_mistral, readme_openrouter, readme_gemini, readme_openai_gpt4o, readme_anthropic_claude35_sonnet [EXTRACTED 1.00]
- **Pragma Capture-OCR-LLM-Delivery Pipeline** — main, capture, llm, bot, overlay [INFERRED 0.85]

## Communities (33 total, 7 thin omitted)

### Community 0 - "Docs and Dependencies Overview"
Cohesion: 0.09
Nodes (25): Anthropic (Claude 3.5 Sonnet), .env Environment Configuration, .env.example, Google Gemini, history.log, Mistral AI, OBS (Screen Capture Software), OpenAI (GPT-4o) (+17 more)

### Community 1 - "overlay.py"
Cohesion: 0.29
Nodes (3): _extract_code_blocks(), _split_say_and_points(), Tkinter

### Community 2 - "llm.py"
Cohesion: 0.27
Nodes (4): get_app_data_dir(), check_tokens(), log_history(), process_task()

### Community 3 - "capture.py"
Cohesion: 0.19
Nodes (9): capture_monitor_image(), enable_dpi_awareness(), _get_foreground_center(), get_mouse_position(), get_target_monitor(), list_monitors(), MonitorInfo, _POINT (+1 more)

### Community 4 - "SessionController"
Cohesion: 0.07
Nodes (5): WasapiLoopbackCapture, SessionController, on_first(), on_text(), QuestionEvent

### Community 5 - "bot.py"
Cohesion: 0.09
Nodes (19): answer_callback(), autodetect_chat_id(), chunk_telegram_message(), delete_message(), download_file_bytes(), edit_message(), get_updates(), send_message() (+11 more)

### Community 7 - "importers.py"
Cohesion: 0.07
Nodes (31): _chunk_code_lines(), _chunk_python_ast(), chunk_text(), ChunkData, _extract_docx_text(), _extract_html_text(), _extract_pdf_text(), extract_vocabulary() (+23 more)

### Community 8 - "main.py"
Cohesion: 0.13
Nodes (4): _make_red_test_png_b64(), ProviderRegistry, AppSnapshot, test_end_to_end_defense_flow()

### Community 9 - "QuestionCoordinator"
Cohesion: 0.12
Nodes (14): Candidate, Decision, _merge_kind(), QuestionCoordinator, Utterance, Classification, classify(), is_expand_request() (+6 more)

### Community 10 - "dashboard.py"
Cohesion: 0.13
Nodes (10): BinaryAsset, ModelAsset, _can_bind_loopback(), _check_avx_win32(), check_environment(), check_server(), EnvFacts, PreflightIssue (+2 more)

### Community 11 - "test_storage_security.py"
Cohesion: 0.10
Nodes (10): redact(), register_secret(), unregister_secret(), Cipher, _DataBlob, SecretStore, WindowsDpapiCipher, test_dpapi_secret_store_roundtrip() (+2 more)

### Community 12 - "PragmaDB"
Cohesion: 0.11
Nodes (3): _now_ms(), PragmaDB, test_db_profiles_lines_sessions_and_export()

### Community 13 - "AsrAssets"
Cohesion: 0.20
Nodes (4): AsrAssets, DownloadProgress, AsrManager, TranscriptEvent

### Community 14 - "adapters.py"
Cohesion: 0.06
Nodes (28): AnthropicAdapter, ChatRequest, create_adapter(), GeminiAdapter, _iter_sse_json(), ModelInfo, OpenAICompatibleAdapter, ProviderAdapter (+20 more)

### Community 15 - "NetGuard"
Cohesion: 0.11
Nodes (6): check_endpoint(), is_loopback_url(), NetGuard, UrlCheck, test_netguard_offline_and_redirect_blocking(), test_openai_anthropic_gemini_streaming_and_retry()

### Community 16 - "DashboardWindow"
Cohesion: 0.06
Nodes (5): DashboardWindow, _bg(), on_prog(), _bg(), _make_card()

### Community 17 - "dataclasses"
Cohesion: 0.19
Nodes (4): compute_rms(), list_playback_devices(), PlaybackDevice, resample_to_16k_mono()

### Community 18 - "whisper_sidecar.py"
Cohesion: 0.16
Nodes (8): apply_vocabulary(), _replace(), encode_wav(), is_hallucination(), _levenshtein(), _norm(), strip_tags(), test_whisper_filters_vocab_and_wav()

### Community 20 - "win32_utils.py"
Cohesion: 0.17
Nodes (5): test_win32_protection_and_bounds_fallback(), apply_window_stealth(), default_overlay_rect(), display_protection_supported(), sanitize_bounds()

### Community 21 - "config.py"
Cohesion: 0.23
Nodes (9): AudioSettings, get_prompt(), _merge_dataclass(), RoleTarget, Settings, _settings_from_dict(), _settings_to_dict(), ShortcutSettings (+1 more)

### Community 22 - "SettingsStore"
Cohesion: 0.25
Nodes (4): ProviderConfig, SettingsStore, _make_ctrl(), test_settings_store_and_dotenv_migration()

### Community 23 - "main"
Cohesion: 0.22
Nodes (12): main(), do_fast_snap(), do_panic(), do_quit(), handle_hotkey(), open_region_picker(), cleanup(), on_submit() (+4 more)

### Community 25 - "WhisperSidecar"
Cohesion: 0.21
Nodes (3): _free_port(), WhisperResult, WhisperSidecar

### Community 26 - "test_providers_netguard.py"
Cohesion: 0.22
Nodes (5): BudgetCheck, BudgetManager, BudgetLimits, ModelPrice, test_budget_manager_limits_and_unknown_price()

### Community 27 - "ocr.py"
Cohesion: 0.27
Nodes (3): _configure_tesseract_cmd(), extract_text_local(), ocr_available()

### Community 29 - "io"
Cohesion: 0.25
Nodes (3): make_screenshot(), prepare_image_for_llm(), test_prepare_image_crop_blur_and_resize()

## Knowledge Gaps
- **9 isolated node(s):** `stop.bat`, `Anthropic (Claude 3.5 Sonnet)`, `Google Gemini`, `OBS (Screen Capture Software)`, `OpenAI (GPT-4o)` (+4 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 252 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `DashboardWindow` connect `DashboardWindow` to `SessionController`, `main.py`, `dashboard.py`, `PragmaDB`, `AsrAssets`, `config.py`, `SettingsStore`, `main`?**
  _High betweenness centrality (0.126) - this node is a cross-community bridge._
- **Are the 9 inferred relationships involving `DashboardWindow` (e.g. with `AsrAssets` and `DownloadProgress`) actually correct?**
  _`DashboardWindow` has 9 INFERRED edges - model-reasoned connections that need verification._
- **What connects `stop.bat`, `Anthropic (Claude 3.5 Sonnet)`, `Google Gemini` to the rest of the system?**
  _9 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `Docs and Dependencies Overview` be split into smaller, more focused modules?**
  _Cohesion score 0.0907258064516129 - nodes in this community are weakly interconnected._
- **Why does `NetGuard` connect `NetGuard` to `llm.py`, `importers.py`, `main.py`, `dashboard.py`, `AsrAssets`, `adapters.py`, `whisper_sidecar.py`, `SettingsStore`, `main`, `WhisperSidecar`, `test_providers_netguard.py`?**
  _High betweenness centrality (0.088) - this node is a cross-community bridge._
- **Are the 2 inferred relationships involving `SessionController` (e.g. with `TelegramBridge` and `DashboardWindow`) actually correct?**
  _`SessionController` has 2 INFERRED edges - model-reasoned connections that need verification._
- **Should `SessionController` be split into smaller, more focused modules?**
  _Cohesion score 0.0671602326811211 - nodes in this community are weakly interconnected._