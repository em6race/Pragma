"""Multilingual (SK/UK/RU/EN) utterance detector for oral project defenses."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Literal

UtteranceKind = Literal[
    "question",
    "follow_up",
    "statement",
    "small_talk",
    "coding_task",
    "screen_reference",
    "unknown",
]


@dataclass(frozen=True)
class Classification:
    kind: UtteranceKind
    confidence: Literal["high", "low"]


_SMALL_TALK = (
    re.compile(r"\b(can you hear me|hear me ok|see my screen|nice to meet|thank(s| you)|good (morning|afternoon|evening)|hello|hi there)\b"),
    re.compile(r"(počujete ma|vidíte obrazovku|dobrý deň|dobré ráno|dobrý večer|ako sa máte|ďakujem|teší ma|ahoj|čau)", re.U),
    re.compile(r"(мене чути|чуєте мене|екран видно|добрий (день|вечір)|доброго ранку|дякую|як справи|привіт|вітаю)", re.U),
    re.compile(r"(меня слышно|слышите меня|экран видно|добрый (день|вечер)|доброе утро|спасибо|как дела|привет|здравствуйте)", re.U),
)

_COURTESY_PREFIX = re.compile(
    r"^(?:(?:dobrý deň|dobré ráno|ahoj|ďakujem|prosím|no|tak|dobre|super|ok|okay|hello|hi|thanks|"
    r"привіт|вітаю|дякую|добрий день|доброго ранку|ну|так|добре|гаразд|"
    r"здравствуйте|привет|спасибо|добрый день|хорошо|ладно)[\s,.!;:—–-]*)+",
    re.U,
)

_SCREEN_REF = (
    re.compile(r"\b(on (the|my|your) screen|this line|line \d+|\d+\w*\s+line|what does this (code|function|line) do|look at this)\b"),
    re.compile(r"(tento riadok|na tomto riadku|tu v kóde|v tomto riadku|riad(?:ok|ku)\s*\d+|\d+\.?\s*riad(?:ok|ku)|čo je tu|toto tu|na obrazovke|ukážte.*kód)", re.U),
    re.compile(r"(цей рядок|на ц(?:ій|ьому) (?:строці|рядку)|(?:рядок|рядк[ау]|строк[ауці])\s*\d+|\d+\s*(?:строці|строка|рядку|рядок)|отут|на екрані|подивіться на (?:код|екран)|що тут|оце тут)", re.U),
    re.compile(r"(эта строка|на этой строке|строк[аеу]\s*\d+|\d+\s*(?:строке|строка)|вот тут|на экране|посмотрите на (?:код|екран)|что делает эт(?:от|а))", re.U),
)

_LINE_BREAKDOWN = (
    re.compile(r"\b(line by line|explain this function|walk through this function|every line)\b"),
    re.compile(r"(po riadkoch|riadok po riadku|každý riadok|vysvetli(?:te)?(?: túto)? funkciu|čo robí táto funkcia)", re.U),
    re.compile(r"(по рядках|рядок за рядком|построчно|кожен рядок|поясніть(?: цю)? функцію|що робить ця функція)", re.U),
    re.compile(r"(по строкам|каждую строку|объясни(?:те)?(?: эту)? функцию|что делает эта функция)", re.U),
)

_FOLLOW_UP = (
    re.compile(r"^(and |so |but )?(why|what about|what if|how so|elaborate|go deeper|tell me more|more details)\b"),
    re.compile(r"^(a |ale |tak )?(prečo|načo|čo ak|aký je|podrobnejšie|môžete vysvetliť|v akom zmysle)\b", re.U),
    re.compile(r"^(а |і |але )?(чому|навіщо|що якщо|а якщо|детальніше|поясніть|в якому сенсі)(?!\w)", re.U),
    re.compile(r"^(а |и |но )?(почему|зачем|что если|а если|подробнее|поясните|в каком смысле)(?!\w)", re.U),
)

_LEADS = (
    re.compile(r"^(what|why|how|when|where|which|who|is|are|do|does|did|can|could|would|tell me|explain|describe|compare|define)\b"),
    re.compile(r"^(čo|prečo|načo|ako|kedy|kde|aký|aká|aké|ktorý|kto|koľko|vysvetli|vysvetlite|popíšte|porovnajte|povedzte|prečo ste)\b", re.U),
    re.compile(r"^(що|чим|чому|навіщо|як|коли|де|який|яка|яке|які|хто|скільки|розкажіть|поясніть|опишіть|порівняйте|назвіть|чи)(?!\w)", re.U),
    re.compile(r"^(что|чем|почему|зачем|как|когда|где|какой|какая|какое|какие|кто|сколько|расскажите|объясните|опишите|сравните|назовите)(?!\w)", re.U),
)

_FOLLOW_UP_PREFIX = re.compile(r"^(?:a|ale|tak|and|so|but|а|і|але|и|но|podrobnejšie|детальніше|подробнее|elaborate|tell me more)\b", re.U)
_EXPAND_RE = re.compile(
    r"\b(more detail|elaborate|go deeper)\b|podrobnejšie|vysvetli podrobne|детальніше|докладніше|подробнее",
    re.I | re.U,
)


def normalize(text: str) -> str:
    s = (text or "").lower()
    s = re.sub(r'[«»"“”„]', "", s)
    return re.sub(r"\s+", " ", s).strip()


def is_expand_request(text: str) -> bool:
    return bool(_EXPAND_RE.search(normalize(text)))


def starts_question(text: str) -> bool:
    t = normalize(text)
    return any(r.match(t) for r in _LEADS) or any(r.search(t) for r in _SCREEN_REF)


def _strip_courtesy(text: str) -> str:
    s = _COURTESY_PREFIX.sub("", text).strip()
    parts = [p.strip() for p in re.split(r"(?<=[.?!])\s+", s) if p.strip()]
    kept: list[str] = []
    for part in parts:
        clean_part = _COURTESY_PREFIX.sub("", part).strip()
        if not clean_part:
            continue
        if any(r.search(clean_part) for r in _SMALL_TALK) and not any(lr.match(clean_part) for lr in _LEADS):
            continue
        kept.append(clean_part)
    return " ".join(kept).strip()


def classify(raw: str) -> Classification:
    """Classify a transcribed mentor utterance for oral defense automation."""
    t = normalize(raw)
    if not t or len(t) < 3:
        return Classification("unknown", "low")

    # Strip greeting/small-talk parts first to see if a real question follows
    core = _strip_courtesy(t)
    if not core:
        return Classification("small_talk", "high")

    if any(r.search(core) for r in _LINE_BREAKDOWN):
        return Classification("coding_task", "high")

    if any(r.search(core) for r in _SCREEN_REF):
        return Classification("screen_reference", "high")

    if any(r.match(core) for r in _FOLLOW_UP) and (len(core.split()) <= 4 or _FOLLOW_UP_PREFIX.match(core)):
        return Classification("follow_up", "high")

    has_qmark = core.endswith("?") or "?" in core
    has_lead = any(r.match(core) for r in _LEADS)
    if has_qmark and (has_lead or len(core.split()) >= 3):
        return Classification("question", "high")
    if has_lead and len(core.split()) >= 3:
        return Classification("question", "high")
    if has_qmark:
        return Classification("question", "low")
    if len(core.split()) >= 6:
        return Classification("statement", "low")
    return Classification("unknown", "low")


def similarity(a: str, b: str) -> float:
    """Word-level Jaccard similarity for question deduplication."""
    wa = set(re.findall(r"[\w]+", normalize(a)))
    wb = set(re.findall(r"[\w]+", normalize(b)))
    if not wa or not wb:
        return 0.0
    inter = len(wa & wb)
    union = len(wa | wb)
    return inter / float(union or 1)
