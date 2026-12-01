"""Importers for project source directories, lectures (PDF/DOCX/MD/TXT), and Moodle HTML."""

from __future__ import annotations

import ast
import hashlib
import json
import re
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path

from bs4 import BeautifulSoup
from docx import Document as DocxDocument
from pypdf import PdfReader

IGNORE_DIRS = {
    ".git",
    "node_modules",
    ".venv",
    "venv",
    "__pycache__",
    "bin",
    "obj",
    "dist",
    "build",
    ".idea",
    ".vs",
    "graphify-out",
}

CODE_EXTENSIONS = {
    ".py",
    ".sh",
    ".bash",
    ".ps1",
    ".c",
    ".cpp",
    ".h",
    ".hpp",
    ".cs",
    ".java",
    ".js",
    ".ts",
    ".tsx",
    ".jsx",
    ".sql",
    ".html",
    ".css",
    ".json",
    ".yaml",
    ".yml",
    ".md",
}

MAX_FILE_BYTES = 512 * 1024

_HEADING_RE = re.compile(r"^(#{1,6}\s+.+|[A-ZÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽА-ЯІЇЄҐ][A-ZÁÄČĎÉÍĹĽŇÓÔŔŠŤÚÝŽА-ЯІЇЄҐ0-9 &/,-]{2,60}:?|.{2,60}:)$", re.UNICODE)
_FUNC_DEF_RE = re.compile(
    r"^\s*(?:(?:async\s+)?(?:def|function)\s+([A-Za-z_]\w*)|class\s+([A-Za-z_]\w*)|([A-Za-z_]\w*)\s*\(\)\s*\{)"
)
_CLI_TOOLS = (
    "awk", "sed", "grep", "sort", "uniq", "cut", "head", "tail", "cat", "chmod", "chown",
    "sudo", "ssh", "scp", "ss", "netstat", "sha256sum", "openssl", "tar", "find", "xargs",
    "systemctl", "journalctl", "crontab", "ps", "kill", "curl", "wget", "exiftool",
)


@dataclass
class ChunkData:
    id: str
    document_id: str
    doc_name: str
    ord: int
    section: str
    file_path: str
    line_start: int
    line_end: int
    kind: str  # 'code' | 'lecture' | 'assignment' | 'notes'
    text: str


@dataclass
class ImportedDoc:
    id: str
    name: str
    path: str
    kind: str
    mtime: float
    chunks: list[ChunkData] = field(default_factory=list)


def _stable_id(prefix: str, key: str) -> str:
    digest = hashlib.sha1(key.encode("utf-8", errors="ignore")).hexdigest()[:16]
    return f"{prefix}_{digest}"


def _read_text_with_fallback(path: Path) -> str:
    raw = path.read_bytes()
    for enc in ("utf-8-sig", "utf-8", "cp1250", "cp1251", "latin-1"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def _format_numbered_lines(lines: list[str], start_line: int) -> str:
    return "\n".join(f"{start_line + idx}: {line}" for idx, line in enumerate(lines))


def chunk_text(text: str, max_chars: int = 700) -> list[tuple[str, str]]:
    """Split prose on headings and blank lines into ~max_chars pieces, preserving nearest heading."""
    out: list[tuple[str, str]] = []
    section = ""
    buf: list[str] = []

    def flush() -> None:
        nonlocal buf
        joined = "\n".join(buf).strip()
        if joined:
            out.append((section, joined))
        buf = []

    for raw in text.replace("\r", "").split("\n"):
        line = raw.rstrip()
        trimmed = line.strip()
        if trimmed and len(trimmed) <= 60 and _HEADING_RE.match(trimmed) and not re.search(r"[.!?]$", trimmed):
            flush()
            section = re.sub(r"^#+\s*", "", trimmed).rstrip(":")
            continue
        if not trimmed:
            if len("\n".join(buf)) > max_chars // 2:
                flush()
            continue
        if len("\n".join(buf)) + len(line) > max_chars:
            flush()
        if len(line) > max_chars:
            for start in range(0, len(line), max_chars):
                buf.append(line[start : start + max_chars])
                flush()
            continue
        buf.append(line)
    flush()
    return out


def _chunk_python_ast(source: str, doc_id: str, doc_name: str, rel_path: str) -> list[ChunkData]:
    lines = source.splitlines()
    if not lines:
        return []
    try:
        tree = ast.parse(source)
    except SyntaxError:
        return _chunk_code_lines(lines, doc_id, doc_name, rel_path)

    chunks: list[ChunkData] = []
    covered: list[tuple[int, int]] = []
    ord_idx = 0

    for node in tree.body:
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
            start = getattr(node, "lineno", 1)
            end = getattr(node, "end_lineno", start)
            covered.append((start, end))
            if end - start + 1 <= 75:
                seg = lines[start - 1 : end]
                chunks.append(
                    ChunkData(
                        id=_stable_id("chk", f"{doc_id}:{ord_idx}:{start}"),
                        document_id=doc_id,
                        doc_name=doc_name,
                        ord=ord_idx,
                        section=node.name,
                        file_path=rel_path,
                        line_start=start,
                        line_end=end,
                        kind="code",
                        text=_format_numbered_lines(seg, start),
                    )
                )
                ord_idx += 1
            else:
                # Split large classes/functions into overlapping windows keeping method context.
                for w_start in range(start, end + 1, 50):
                    w_end = min(end, w_start + 59)
                    seg = lines[w_start - 1 : w_end]
                    chunks.append(
                        ChunkData(
                            id=_stable_id("chk", f"{doc_id}:{ord_idx}:{w_start}"),
                            document_id=doc_id,
                            doc_name=doc_name,
                            ord=ord_idx,
                            section=f"{node.name} (L{w_start}-L{w_end})",
                            file_path=rel_path,
                            line_start=w_start,
                            line_end=w_end,
                            kind="code",
                            text=_format_numbered_lines(seg, w_start),
                        )
                    )
                    ord_idx += 1
                    if w_end == end:
                        break

    # Capture module-level code (imports, constants, entrypoint) in chunks if nothing or top-level exists.
    covered_set = {ln for s, e in covered for ln in range(s, e + 1)}
    uncovered = [(idx + 1, line) for idx, line in enumerate(lines) if (idx + 1) not in covered_set and line.strip()]
    if uncovered:
        for i in range(0, len(uncovered), 45):
            block = uncovered[i : i + 45]
            start_ln = block[0][0]
            end_ln = block[-1][0]
            text = "\n".join(f"{ln}: {txt}" for ln, txt in block)
            chunks.append(
                ChunkData(
                    id=_stable_id("chk", f"{doc_id}:mod:{ord_idx}:{start_ln}"),
                    document_id=doc_id,
                    doc_name=doc_name,
                    ord=ord_idx,
                    section="module-level",
                    file_path=rel_path,
                    line_start=start_ln,
                    line_end=end_ln,
                    kind="code",
                    text=text,
                )
            )
            ord_idx += 1

    chunks.sort(key=lambda c: c.line_start)
    for i, c in enumerate(chunks):
        c.ord = i
    return chunks


def _chunk_code_lines(lines: list[str], doc_id: str, doc_name: str, rel_path: str) -> list[ChunkData]:
    if not lines:
        return []
    headers: list[tuple[int, str]] = []
    for idx, line in enumerate(lines, 1):
        m = _FUNC_DEF_RE.match(line)
        if m:
            name = next((g for g in m.groups() if g), "")
            if name:
                headers.append((idx, name))

    chunks: list[ChunkData] = []
    ord_idx = 0
    step = 45
    window = 55
    for start in range(1, len(lines) + 1, step):
        end = min(len(lines), start + window - 1)
        seg = lines[start - 1 : end]
        nearest = ""
        for h_ln, h_name in headers:
            if h_ln <= end:
                nearest = h_name
        chunks.append(
            ChunkData(
                id=_stable_id("chk", f"{doc_id}:{ord_idx}:{start}"),
                document_id=doc_id,
                doc_name=doc_name,
                ord=ord_idx,
                section=nearest or f"L{start}-L{end}",
                file_path=rel_path,
                line_start=start,
                line_end=end,
                kind="code",
                text=_format_numbered_lines(seg, start),
            )
        )
        ord_idx += 1
        if end == len(lines):
            break
    return chunks


def _import_graphify_summary(root_dir: Path) -> ImportedDoc | None:
    graph_file = root_dir / "graphify-out" / "graph.json"
    if not graph_file.exists():
        return None
    try:
        data = json.loads(graph_file.read_text(encoding="utf-8"))
        nodes = {n["id"]: n for n in data.get("nodes", []) if isinstance(n, dict) and "id" in n}
        links = data.get("links", [])
        calls: list[str] = []
        deg: Counter[str] = Counter()
        for e in links:
            src, tgt = e.get("source"), e.get("target")
            if src in nodes and tgt in nodes:
                deg[src] += 1
                deg[tgt] += 1
                if e.get("relation") == "calls" and len(calls) < 40:
                    calls.append(f"{nodes[src].get('label', src)} -> {nodes[tgt].get('label', tgt)}")
        top_nodes = [f"{nodes[nid].get('label', nid)} ({cnt} edges)" for nid, cnt in deg.most_common(15)]
        lines = ["Ключові вузли проєкту (з graphify):"] + [f"- {x}" for x in top_nodes]
        if calls:
            lines.append("\nОсновні виклики:")
            lines.extend(f"- {c}" for c in calls)
        text = "\n".join(lines)
        doc_id = _stable_id("doc", str(graph_file))
        return ImportedDoc(
            id=doc_id,
            name="graphify-summary",
            path=str(graph_file),
            kind="code",
            mtime=graph_file.stat().st_mtime,
            chunks=[
                ChunkData(
                    id=_stable_id("chk", f"{doc_id}:0"),
                    document_id=doc_id,
                    doc_name="graphify-summary",
                    ord=0,
                    section="Project Call Graph Summary",
                    file_path="graphify-out/graph.json",
                    line_start=1,
                    line_end=1,
                    kind="code",
                    text=text,
                )
            ],
        )
    except Exception:
        return None


def import_project_dir(root_dir: Path) -> list[ImportedDoc]:
    """Scan a project folder and extract line-numbered code chunks (and graphify summary if present)."""
    root = Path(root_dir)
    if not root.is_dir():
        return []

    docs: list[ImportedDoc] = []
    for path in sorted(root.rglob("*")):
        if not path.is_file():
            continue
        if any(part in IGNORE_DIRS for part in path.relative_to(root).parts):
            continue
        if path.suffix.lower() not in CODE_EXTENSIONS:
            continue
        try:
            st = path.stat()
            if st.st_size == 0 or st.st_size > MAX_FILE_BYTES:
                continue
            rel = path.relative_to(root).as_posix()
            text = _read_text_with_fallback(path)
            doc_id = _stable_id("doc", str(path.resolve()))
            if path.suffix.lower() == ".py":
                chunks = _chunk_python_ast(text, doc_id, path.name, rel)
            else:
                chunks = _chunk_code_lines(text.splitlines(), doc_id, path.name, rel)
            if chunks:
                docs.append(
                    ImportedDoc(
                        id=doc_id,
                        name=path.name,
                        path=str(path.resolve()),
                        kind="code",
                        mtime=st.st_mtime,
                        chunks=chunks,
                    )
                )
        except Exception:
            continue

    graph_doc = _import_graphify_summary(root)
    if graph_doc:
        docs.append(graph_doc)
    return docs


def _extract_html_text(raw_html: str) -> str:
    soup = BeautifulSoup(raw_html, "html.parser")
    for tag in soup(["script", "style", "nav", "footer", "header", "noscript", "svg"]):
        tag.decompose()
    main = soup.find(attrs={"role": "main"}) or soup.find("main") or soup.body or soup
    parts: list[str] = []
    for el in main.find_all(["h1", "h2", "h3", "h4", "p", "li", "pre"]):
        txt = el.get_text(" ", strip=True) if el.name != "pre" else el.get_text("\n", strip=False).strip()
        if not txt:
            continue
        if el.name in ("h1", "h2", "h3", "h4"):
            parts.append(f"\n# {txt}")
        elif el.name == "pre":
            parts.append(f"```\n{txt}\n```")
        elif el.name == "li":
            parts.append(f"- {txt}")
        else:
            parts.append(txt)
    if parts:
        return "\n".join(parts)
    return main.get_text("\n", strip=True)


def _extract_pdf_text(path: Path) -> str:
    reader = PdfReader(str(path))
    pages = [page.extract_text() or "" for page in reader.pages]
    return "\n\n".join(p.strip() for p in pages if p.strip())


def _extract_docx_text(path: Path) -> str:
    doc = DocxDocument(str(path))
    parts: list[str] = []
    for p in doc.paragraphs:
        if p.text.strip():
            parts.append(p.text.strip())
    for tbl in doc.tables:
        for row in tbl.rows:
            cells = [c.text.strip() for c in row.cells if c.text.strip()]
            if cells:
                parts.append(" | ".join(cells))
    return "\n".join(parts)


def import_doc_file(path: Path, kind: str = "lecture") -> ImportedDoc:
    """Import a lecture PDF/DOCX/MD/TXT or Moodle HTML assignment file into chunks."""
    p = Path(path).resolve()
    ext = p.suffix.lower()
    inferred_kind = "assignment" if ext in (".html", ".htm") and kind == "lecture" else kind

    if ext == ".pdf":
        text = _extract_pdf_text(p)
    elif ext == ".docx":
        text = _extract_docx_text(p)
    elif ext in (".html", ".htm"):
        text = _extract_html_text(_read_text_with_fallback(p))
    else:
        text = _read_text_with_fallback(p)

    doc_id = _stable_id("doc", str(p))
    raw_chunks = chunk_text(text, max_chars=700)
    chunks = [
        ChunkData(
            id=_stable_id("chk", f"{doc_id}:{idx}"),
            document_id=doc_id,
            doc_name=p.name,
            ord=idx,
            section=sec,
            file_path=p.name,
            line_start=0,
            line_end=0,
            kind=inferred_kind,
            text=txt,
        )
        for idx, (sec, txt) in enumerate(raw_chunks)
    ]
    return ImportedDoc(
        id=doc_id,
        name=p.name,
        path=str(p),
        kind=inferred_kind,
        mtime=p.stat().st_mtime if p.exists() else 0.0,
        chunks=chunks,
    )


def extract_vocabulary(docs: list[ImportedDoc], limit: int = 120) -> list[str]:
    """Extract technical identifiers, acronyms, and CLI terms for ASR post-correction."""
    counts: Counter[str] = Counter()
    ident_re = re.compile(r"\b[A-Za-z][A-Za-z0-9_]{2,32}\b")
    flag_re = re.compile(r"(?:^|\s)(-[A-Za-z]{1,8}|--[a-z0-9-]{2,20})\b")

    for doc in docs:
        for ch in doc.chunks:
            if ch.section and 3 <= len(ch.section) <= 32 and " " not in ch.section:
                counts[ch.section] += 4
            for m in ident_re.findall(ch.text):
                low = m.lower()
                if low in _CLI_TOOLS:
                    counts[low] += 5
                elif "_" in m or any(c.isupper() for c in m[1:]) or m.isupper():
                    if 3 <= len(m) <= 30:
                        counts[m] += 2
            for f in flag_re.findall(ch.text):
                counts[f.strip()] += 1

    seen_low: set[str] = set()
    vocab: list[str] = []
    for term, _ in counts.most_common(limit * 3):
        low = term.lower()
        if low in seen_low or low in {"true", "false", "none", "null", "self", "return", "import", "from"}:
            continue
        seen_low.add(low)
        vocab.append(term)
        if len(vocab) >= limit:
            break
    return vocab
