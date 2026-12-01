"""BM25 retriever with Slovak/Ukrainian/Russian/English normalization and direct line lookup."""

from __future__ import annotations

import math
import re
from typing import Any

_STOP_WORDS = frozenset(
    """
    the a an and or of to in on for with is are was were be been it this that you your i my me we our
    what how why when where which who do does did can could would should about tell me explain
    a aj alebo ani aby ako ak ale by bol bola boli bolo byť čo či do pre pri po pod nad na no
    o od po pod pre preto pretože že sa si sme ste sú som tak tiež to tá ten tieto tento toto tu
    tam už v vo z zo za ze je sú nám vám ich jeho jej môj tvoj náš váš prosím vysvetlite povedzte
    ukážte riadok riadku funkcia
    і та й або чи у в на з із зі до для про від при по під над що як це цей ця ці ви ваш я мій
    мені ми наш не ні так бо ж би то розкажіть поясніть покажіть рядок рядку функція
    и в во на с со по к ко из за от до для о об что как это этот эта эти вы ваш я мой мне мы наш
    ли не да но а или же бы то так расскажите расскажи объясните объясни покажите строка строке функция
    """.split()
)

_TOKEN_RE = re.compile(r"[\w+#.-]+", re.UNICODE)
_LINE_QUERY_RE = re.compile(
    r"(?:(?:riadok|riadku|riadky|рядок|рядку|рядки|строка|строке|строці|строку|line|lines)\s*[:#№]?\s*(\d{1,5})"
    r"|(\d{1,5})\s*(?:-?[ійую]|-?[ая])?\s*(?:riadok|riadku|рядок|рядку|строка|строці|строку|line)"
    r"|\bL(\d{1,5})\b)",
    re.IGNORECASE | re.UNICODE,
)


def tokenize(text: str) -> list[str]:
    """Tokenize multilingual technical text with light suffix trimming for BM25."""
    tokens: list[str] = []
    for raw in _TOKEN_RE.findall(text.lower()):
        cleaned = raw.strip("._-")
        if len(cleaned) <= 1 or cleaned in _STOP_WORDS:
            continue
        if len(cleaned) > 6 and re.search(r"[а-яіїєґáščťžýíéúäôňďŕ]", cleaned):
            cleaned = cleaned[:6]
        elif len(cleaned) > 8:
            cleaned = cleaned[:8]
        tokens.append(cleaned)
    return tokens


def extract_line_numbers(question: str) -> list[int]:
    """Extract explicit line numbers mentioned in a question (e.g. 'riadok 123' / '123 строці')."""
    found: list[int] = []
    for match in _LINE_QUERY_RE.findall(question or ""):
        num_str = next((g for g in match if g), "")
        if num_str:
            num = int(num_str)
            if 1 <= num <= 50000 and num not in found:
                found.append(num)
    return found


def _extract_code_identifiers(question: str) -> list[str]:
    return [
        tok
        for tok in re.findall(r"[A-Za-z_][A-Za-z0-9_.-]{2,32}|-[A-Za-z]{1,8}|\$\d+", question or "")
        if tok.lower() not in _STOP_WORDS
    ]


class Bm25Index:
    """In-memory BM25 retriever across project code and lecture chunks."""

    def __init__(self, chunks: list[dict[str, Any]]) -> None:
        self._docs: list[tuple[dict[str, Any], dict[str, int], int]] = []
        self._df: dict[str, int] = {}
        total_len = 0

        for ch in chunks:
            haystack = f"{ch.get('doc_name', '')} {ch.get('file_path', '')} {ch.get('section', '')} {ch.get('text', '')}"
            toks = tokenize(haystack)
            tf: dict[str, int] = {}
            for tok in toks:
                tf[tok] = tf.get(tok, 0) + 1
            for tok in tf:
                self._df[tok] = self._df.get(tok, 0) + 1
            self._docs.append((ch, tf, len(toks)))
            total_len += len(toks)

        self._avg_len = total_len / max(1, len(self._docs))

    @property
    def size(self) -> int:
        return len(self._docs)

    def search(
        self,
        query: str,
        k: int = 5,
        kinds: tuple[str, ...] | None = None,
    ) -> list[tuple[dict[str, Any], float]]:
        q_tokens = list(dict.fromkeys(tokenize(query)))
        raw_idents = _extract_code_identifiers(query)
        n_docs = len(self._docs)
        if n_docs == 0:
            return []

        k1 = 1.2
        b = 0.75
        scored: list[tuple[dict[str, Any], float]] = []

        for ch, tf, doc_len in self._docs:
            if kinds and ch.get("kind") not in kinds:
                continue
            score = 0.0
            for tok in q_tokens:
                freq = tf.get(tok, 0)
                if not freq:
                    continue
                df = self._df.get(tok, 0)
                idf = math.log(1.0 + (n_docs - df + 0.5) / (df + 0.5))
                denom = freq + k1 * (1.0 - b + (b * doc_len) / (self._avg_len or 1.0))
                score += (idf * freq * (k1 + 1.0)) / denom

            raw_text = f"{ch.get('file_path', '')} {ch.get('section', '')} {ch.get('text', '')}"
            for ident in raw_idents:
                if ident in raw_text:
                    score += 2.0

            if score > 0.0:
                scored.append((ch, score))

        scored.sort(key=lambda item: item[1], reverse=True)
        return scored[:k]


def _slice_line_window(chunk: dict[str, Any], target_line: int, radius: int = 15) -> dict[str, Any]:
    lines = chunk.get("text", "").splitlines()
    if not lines:
        return chunk
    selected: list[str] = []
    min_ln = target_line - radius
    max_ln = target_line + radius
    for raw in lines:
        m = re.match(r"^(\d+):", raw)
        if m:
            ln = int(m.group(1))
            if min_ln <= ln <= max_ln:
                selected.append(raw)
        else:
            selected.append(raw)
    if not selected:
        return chunk
    copy = dict(chunk)
    copy["text"] = "\n".join(selected)
    copy["section"] = f"{chunk.get('section', '')} [around L{target_line}]".strip()
    return copy


def retrieve_context(
    index: Bm25Index,
    all_chunks: list[dict[str, Any]],
    question: str,
    k_code: int = 4,
    k_docs: int = 4,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Retrieve relevant project code chunks (with line-number priority) and lecture chunks."""
    line_nums = extract_line_numbers(question)
    code_hits: list[dict[str, Any]] = []
    seen_ids: set[str] = set()

    if line_nums:
        q_low = question.lower()
        for ch in all_chunks:
            if ch.get("kind") != "code":
                continue
            ls = int(ch.get("line_start", 0))
            le = int(ch.get("line_end", 0))
            if ls <= 0 or le <= 0:
                continue
            for target in line_nums:
                if ls <= target <= le:
                    cid = str(ch["id"])
                    if cid not in seen_ids:
                        seen_ids.add(cid)
                        # Prioritize chunks whose file name was also mentioned.
                        hint_bonus = 0 if ch.get("file_path", "").lower() in q_low or ch.get("doc_name", "").lower() in q_low else 1
                        sliced = _slice_line_window(ch, target)
                        sliced["_sort_hint"] = hint_bonus
                        code_hits.append(sliced)
                    break
        code_hits.sort(key=lambda c: c.pop("_sort_hint", 1))
        code_hits = code_hits[:k_code]

    if len(code_hits) < k_code:
        for ch, _ in index.search(question, k=k_code * 2, kinds=("code",)):
            cid = str(ch["id"])
            if cid not in seen_ids:
                seen_ids.add(cid)
                code_hits.append(ch)
                if len(code_hits) >= k_code:
                    break

    if not code_hits:
        # Overview questions (e.g. "what does this project do?") may have zero BM25 token overlaps;
        # fall back to the leading chunks of project code so answers stay grounded in real files.
        for ch in all_chunks:
            if ch.get("kind") == "code":
                code_hits.append(ch)
                if len(code_hits) >= min(3, k_code):
                    break

    doc_hits = [ch for ch, _ in index.search(question, k=k_docs, kinds=("lecture", "assignment", "notes"))]
    return code_hits, doc_hits
