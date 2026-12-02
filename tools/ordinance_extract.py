#!/usr/bin/env python3
"""Extract a fare table from an ordinance file (DOCX or PDF).

Prints one JSON object:
  {kind, pages, rows:[{row, from, to, regular, discounted, remark}], warning}

DOCX: real Word tables are read from word/document.xml.
PDF: a text layer is read with PyMuPDF. A scanned PDF has no text layer, and
this tool says so instead of guessing — OCR is a separate, reviewed step.
"""
import json
import os
import re
import sys
import zipfile

ROW_RE = re.compile(r"^\s*(\d{1,3})\s*[.)]?\s+(.*?)\s{2,}(.*?)\s{2,}₱?\s*([\d,]+(?:\.\d+)?)")
OCR_ROW_RE = re.compile(
    r"^(POB|CCLTT|POS|POBLACION|TERMINAL)\s*\|?\s*(.+?)\s+"
    r"(\d{1,3}(?:[.,]\d{2})?)\s+(\d{1,3}(?:[.,]\d{2})?)$",
    re.IGNORECASE,
)


def money(text):
    if text is None:
        return None
    cleaned = re.sub(r"[^0-9.]", "", str(text))
    if not cleaned:
        return None
    try:
        value = float(cleaned)
    except ValueError:
        return None
    return value if value < 100000 else None


def cell_texts(tc):
    return " ".join(
        re.sub(r"<[^>]+>", "", chunk).strip()
        for chunk in re.findall(r"<w:t(?:\s[^>]*)?>(.*?)</w:t>", tc, re.S)
    ).strip()


def docx_tables(path):
    with zipfile.ZipFile(path) as archive:
        names = archive.namelist()
        if "word/document.xml" not in names:
            raise ValueError("not a Word document")
        xml = archive.read("word/document.xml").decode("utf-8", "ignore")
        media = len([n for n in names if n.startswith("word/media/")])
    tables = []
    for tbl in re.findall(r"<w:tbl>.*?</w:tbl>", xml, re.S):
        rows = []
        for tr in re.findall(r"<w:tr[ >].*?</w:tr>", tbl, re.S):
            cells = [
                cell_texts(tc)
                for tc in re.findall(r"<w:tc[ >].*?</w:tc>", tr, re.S)
            ]
            rows.append(cells)
        tables.append(rows)
    return tables, media


def docx_text(path):
    """All paragraph text, including the text inside Word tables."""
    with zipfile.ZipFile(path) as archive:
        xml = archive.read("word/document.xml").decode("utf-8", "ignore")
    lines = []
    for paragraph in re.findall(r"<w:p[ >].*?</w:p>", xml, re.S):
        text = " ".join(
            re.sub(r"<[^>]+>", "", chunk).strip()
            for chunk in re.findall(
                r"<w:t(?:\s[^>]*)?>(.*?)</w:t>", paragraph, re.S
            )
        ).strip()
        if text:
            lines.append(text)
    return "\n".join(lines)


def docx_table_text(tables):
    """The table cells as pipe-separated lines, so a model can follow rows."""
    lines = []
    for table in tables:
        for row in table:
            cells = [re.sub(r"\s+", " ", cell).strip() for cell in row]
            if any(cells):
                lines.append(" | ".join(cells))
    return "\n".join(lines)


def parse_tables(tables):
    rows = []
    for table in tables:
        header = None
        for index, cells in enumerate(table):
            lowered = [c.lower() for c in cells]
            if any("from" in c for c in lowered) and any(
                "fare" in c or "rate" in c for c in lowered
            ):
                header = {"index": index, "cells": lowered}
                break
        if header is None:
            continue

        def column(*needles, default=None):
            for position, name in enumerate(header["cells"]):
                if all(needle in name for needle in needles):
                    return position
            return default

        col_from = column("from")
        col_to = column("to")
        col_regular = column("regular")
        col_discounted = column("discounted")
        col_remark = column("remark")
        if col_from is None or col_to is None or col_regular is None:
            continue

        for cells in table[header["index"] + 1 :]:
            if len(cells) <= max(col_from, col_to, col_regular):
                continue
            raw_row = cells[0].strip() if cells else ""
            if not re.match(r"^\d{1,3}$", raw_row):
                continue
            regular = money(cells[col_regular])
            if regular is None:
                continue
            rows.append(
                {
                    "row": int(raw_row),
                    "from": cells[col_from].strip(),
                    "to": cells[col_to].strip(),
                    "regular": regular,
                    "discounted": money(cells[col_discounted]) if col_discounted is not None else None,
                    "remark": cells[col_remark].strip() if col_remark is not None and col_remark < len(cells) else "",
                }
            )
    return rows


def find_tesseract():
    import shutil
    candidates = [
        os.environ.get("TESSERACT_CMD"),
        r"C:\Program Files\Tesseract-OCR\tesseract.exe",
        r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe",
        shutil.which("tesseract"),
    ]
    for candidate in candidates:
        if candidate and os.path.exists(candidate):
            return candidate
    return None


def ocr_pdf(path):
    """Render pages and read them with Tesseract.

    Returns page text, page size and a small JPEG of each page (base64) so the
    admin can check the reading against the paper. It deliberately does not
    pretend to rebuild the fare table: a scanned matrix column layout is too
    easy to misread for an automatic amount.
    """
    import base64
    import pymupdf
    import subprocess
    import tempfile

    binary = find_tesseract()
    document = pymupdf.open(path)
    folder = tempfile.mkdtemp(prefix="farefair-ocr-")
    pages = []
    for index, page in enumerate(document):
        # Render has no Tesseract binary, so the 400-dpi OCR image would be
        # rendered and discarded. Only pay for it when a binary will use it.
        text = ""
        image_path = ""
        width = 0
        height = 0
        if binary:
            pixmap = page.get_pixmap(dpi=300)
            image_path = os.path.join(folder, f"page-{index + 1}.png")
            pixmap.save(image_path)
            width, height = pixmap.width, pixmap.height
            result = subprocess.run(
                [binary, image_path, "stdout", "--psm", "4"],
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="ignore",
            )
            text = result.stdout or ""
            del pixmap

        # A lighter page for the vision model and the built-in JavaScript OCR.
        # 150 dpi is the point where barangay names stay readable; the old
        # 400-dpi page was what pushed Render over its memory limit.
        ocr_pixmap = page.get_pixmap(dpi=150)
        ocr_path = os.path.join(folder, f"ocr-{index + 1}.png")
        ocr_pixmap.save(ocr_path)
        if not width:
            width, height = ocr_pixmap.width, ocr_pixmap.height
        del ocr_pixmap

        preview = page.get_pixmap(dpi=90)
        preview_path = os.path.join(folder, f"preview-{index + 1}.jpg")
        preview.save(preview_path, jpg_quality=45)
        with open(preview_path, "rb") as handle:
            encoded = base64.b64encode(handle.read()).decode("ascii")
        del preview

        pages.append(
            {
                "page": index + 1,
                "text": text.strip(),
                "width": width,
                "height": height,
                "image": encoded,
                "image_path": image_path,
                "ocr_path": ocr_path,
            }
        )
    return pages


def candidate_rows(pages):
    """Rows read from OCR text, kept as candidates for a human to confirm."""
    rows = []
    number = 0
    for page in pages:
        for line in page["text"].splitlines():
            match = OCR_ROW_RE.match(line.strip())
            if not match:
                continue
            destination = match.group(2).strip(" |")
            if not destination or "DESTINATION" in destination.upper():
                continue
            number += 1
            rows.append(
                {
                    "row": number,
                    "from": match.group(1).upper(),
                    "to": destination,
                    "regular": money(match.group(3)),
                    "discounted": money(match.group(4)),
                    "remark": "",
                    "page": page["page"],
                }
            )
    return rows


def ordinance_metadata(text):
    """Reads the ordinance number and title from the first page text."""
    normalized = re.sub(r"\s+", " ", text or "")
    number_match = re.search(
        r"(SPECIAL\s+)?CITY\s+ORDINANCE\s+NO\.?\s*([0-9][0-9-]*)",
        normalized,
        re.I,
    )
    if number_match:
        prefix = "Special City Ordinance No. " if number_match.group(1) else "City Ordinance No. "
        number = f"{prefix}{number_match.group(2)}"
    else:
        number = ""
    title_match = re.search(
        r"((?:AN\s+ORDINANCE|PRESCRIBING|ESTABLISHING)\s+.*?)(?:Whereas|WHEREAS|BE IT ORDAINED)",
        normalized,
        re.I,
    )
    title = title_match.group(1).strip() if title_match else ""
    return {"number": number, "title": re.sub(r"\s+", " ", title).strip()}


def _pdf_amounts(cell):
    """Reads one table cell that may hold one or several printed amounts.

    PyMuPDF often splits "15.00" into "15 00" followed by a separate "." line,
    so the decimal point has to be reconstructed before the generic money
    parser sees it.
    """
    text = str(cell or "")
    found = re.findall(r"(\d+)\s+(\d{2})\s*\.", text)
    if found:
        return [float(f"{whole}.{cents}") for whole, cents in found]
    values = []
    for line in text.splitlines():
        value = money(line)
        if value is not None:
            values.append(value)
    return values


def _qualify_destination(destination, base):
    """Turns a generic sub-row such as "Proper" into "Concepcion Proper"."""
    if not base or base.lower() in destination.lower():
        return destination
    lowered = destination.lower()
    if lowered == "proper":
        return f"{base} Proper"
    if lowered == "to terminal":
        return f"{base} (To Terminal)"
    return f"{destination}, {base}"


def _pdf_table_row(raw, page_number, counter):
    """Turns one PyMuPDF table row into fare rows.

    The 2009-01-style PDFs print a numbered heading followed by sub-rows such
    as "- Bugho 10.00". The table extractor keeps those sub-rows in the same
    cell, so the destination labels and the amount column are paired from the
    bottom when there are fewer amounts than labels.
    """
    if not raw:
        return []
    cells = [str(cell or "") for cell in raw]
    if len(cells) >= 4:
        number_cell, description, regular_cell, discounted_cell = (
            cells[0],
            cells[1],
            cells[2],
            cells[3],
        )
    elif len(cells) == 3:
        number_cell, description, regular_cell, discounted_cell = (
            cells[0],
            cells[0],
            cells[1],
            cells[2],
        )
    else:
        return []

    regulars = _pdf_amounts(regular_cell)
    if not regulars:
        return []
    discounteds = _pdf_amounts(discounted_cell)

    number_match = re.match(r"^\s*(\d{1,3})\s*[.)]?", number_cell)
    number = int(number_match.group(1)) if number_match else None

    lines = [
        re.sub(r"\s+", " ", line).strip()
        for line in description.splitlines()
    ]
    lines = [line for line in lines if line and line not in {"-", ".", ":"}]
    if lines:
        match = re.match(r"^\s*(\d{1,3})\s*[.)]?\s*(.*)$", lines[0])
        if match:
            if number is None:
                number = int(match.group(1))
            lines[0] = match.group(2).strip()
            if not lines[0]:
                lines.pop(0)

    joined = " ".join(lines)
    origin = "Poblacion"
    if re.search(r"From\s+POBLACION\s+Terminal\s+to", joined, re.I):
        origin = "Poblacion Terminal"
    elif re.search(r"From\s+CALAMBA\s+to", joined, re.I):
        origin = "Calamba"
    elif re.search(r"From\s+POBLACION\s+to", joined, re.I):
        origin = "Poblacion"

    destinations = []
    for line in lines:
        cleaned = re.sub(
            r"^From\s+.*?\s+to\s*:?\s*",
            "",
            line,
            flags=re.I,
        ).strip()
        cleaned = re.sub(
            r"\s+and\s+Vice[- ]Versa.*$",
            "",
            cleaned,
            flags=re.I,
        ).strip()
        cleaned = re.sub(r"^[-–—]\s*", "", cleaned).strip()
        cleaned = re.sub(r"\s*[-–—]\s*$", "", cleaned).strip()
        if not cleaned or cleaned in {"-", "."}:
            continue
        if re.search(r"^From\s+.*\s+to$", cleaned, re.I):
            continue
        if "Tricycle Plying" in cleaned:
            destinations.append("Poblacion")
            continue
        destinations.append(cleaned)

    if not destinations:
        destinations = [origin]

    if "Tricycle Plying" in joined and "POBLACION" in joined.upper():
        destinations = ["Poblacion"]
    else:
        heading = destinations[0]
        base = re.sub(
            r"\s+and\s+Vice[- ]Versa.*$",
            "",
            heading,
            flags=re.I,
        ).strip()
        if "POBLACION" in base.upper():
            base = origin
        if len(destinations) > len(regulars):
            destinations = destinations[len(destinations) - len(regulars):]
            destinations = [
                _qualify_destination(destination, base)
                for destination in destinations
            ]
        elif (
            len(destinations) == len(regulars)
            and len(destinations) > 1
            and "VICE" in heading.upper()
        ):
            destinations = [destinations[0]] + [
                _qualify_destination(destination, base)
                for destination in destinations[1:]
            ]

    rows = []
    for index, amount in enumerate(regulars):
        destination = destinations[index] if index < len(destinations) else origin
        rows.append(
            {
                "row": counter + index + 1,
                "from": origin,
                "to": destination,
                "regular": amount,
                "discounted": (
                    discounteds[index] if index < len(discounteds) else None
                ),
                "remark": "",
                "page": page_number,
            }
        )
    return rows


def pdf_rows(path):
    import pymupdf

    document = pymupdf.open(path)
    pages = len(document)
    text = "\n".join(page.get_text() for page in document)

    # A scan has no text layer. Do not run table detection on it: that work
    # would only be thrown away, and on a 512 MB host the extra page buffers
    # are enough to kill the instance before the vision reader runs.
    if len(text.strip()) < 40:
        ocr_pages = ocr_pdf(path)
        if any(page["text"].strip() for page in ocr_pages):
            candidates = candidate_rows(ocr_pages)
            ocr_text = "\n".join(page["text"] for page in ocr_pages)
            return {
                "kind": "pdf_ocr",
                "pages": pages,
                "rows": candidates,
                "ocr_pages": ocr_pages,
                "ocr_chars": sum(len(page["text"]) for page in ocr_pages),
                "text": ocr_text[:60000],
                "ordinance": ordinance_metadata(ocr_text),
                "warning": (
                    f"OCR read {len(candidates)} row candidate(s) from "
                    f"{pages} scanned page(s). Confirm the amounts against "
                    "the page images before applying."
                ),
            }
        return {
            "kind": "scan_images",
            "pages": pages,
            "ocr_pages": ocr_pages,
            "warning": (
                "This PDF is a scan. The server will read the page images "
                "with the built-in OCR."
            ),
        }

    table_rows = []
    counter = 0
    for page in document:
        try:
            tables = page.find_tables().tables
        except Exception:
            tables = []
        for table in tables:
            try:
                data = table.extract()
            except Exception:
                continue
            for raw in data:
                parsed = _pdf_table_row(raw, page.number + 1, counter)
                table_rows.extend(parsed)
                counter += len(parsed)
    if table_rows:
        return {
            "kind": "pdf_text",
            "pages": pages,
            "rows": table_rows,
            "text": text[:60000],
            "ordinance": ordinance_metadata(text),
            "warning": "",
        }

    rows = []
    for line in text.splitlines():
        match = ROW_RE.match(line.replace("\u00a0", " "))
        if not match:
            continue
        rows.append(
            {
                "row": int(match.group(1)),
                "from": match.group(2).strip(),
                "to": match.group(3).strip(),
                "regular": money(match.group(4)),
                "discounted": None,
                "remark": "",
            }
        )
    warning = "" if rows else "Text was found but no fare rows could be parsed from its layout."
    return {
        "kind": "pdf_text",
        "pages": pages,
        "rows": rows,
        "text": text[:60000],
        "ordinance": ordinance_metadata(text),
        "warning": warning,
    }


def main():
    if len(sys.argv) < 2:
        print(json.dumps({"error": "usage: ordinance_extract.py <file>"}))
        return 1
    path = sys.argv[1]
    extension = os.path.splitext(path)[1].lower()
    try:
        if extension == ".docx":
            tables, media = docx_tables(path)
            rows = parse_tables(tables)
            warning = ""
            if not rows and media:
                warning = (
                    f"This document contains {media} image(s) and no readable fare "
                    "table; it looks like a scan pasted into Word."
                )
            elif not rows:
                warning = "No fare table was recognised in this document."
            text = (docx_text(path) + "\n" + docx_table_text(tables))[:60000]
            result = {
                "kind": "docx",
                "pages": None,
                "tables": len(tables),
                "media": media,
                "rows": rows,
                "text": text,
                "ordinance": ordinance_metadata(text),
                "warning": warning,
            }
        elif extension == ".pdf":
            result = pdf_rows(path)
        else:
            result = {
                "kind": "unknown",
                "pages": None,
                "rows": [],
                "warning": "Only .docx and .pdf are accepted.",
            }
    except Exception as error:  # noqa: BLE001
        result = {"kind": "error", "pages": None, "rows": [], "warning": str(error)}
    # ASCII-escaped JSON survives a Windows cp1252 stdout and is decoded back
    # by JSON.parse on the Node side. A raw peso sign used to crash the upload.
    print(json.dumps(result, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
