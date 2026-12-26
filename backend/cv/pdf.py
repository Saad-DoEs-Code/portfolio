"""Lays the curated CV out as a one-column, text-based PDF that applicant tracking systems can read."""
from __future__ import annotations

import io
from datetime import datetime
from xml.sax.saxutils import escape

from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.platypus import HRFlowable, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

INK = colors.HexColor("#1c2230")
SOFT = colors.HexColor("#5a6375")
ACCENT = colors.HexColor("#3b4fc4")
RULE = colors.HexColor("#c9cfdb")

# Helvetica covers Latin-1 only; swap the few common characters it lacks.
SWAPS = {"→": "->", "←": "<-", "’": "'", "‘": "'", "“": '"', "”": '"', "…": "...", "✓": "", "★": "*", "\u200b": ""}


def _t(text: str) -> str:
    text = str(text or "")
    for a, b in SWAPS.items():
        text = text.replace(a, b)
    text = text.encode("cp1252", errors="ignore").decode("cp1252")
    return escape(" ".join(text.split()))


def _link(url: str, label: str) -> str:
    safe = escape(url, {'"': "&quot;"})
    return f'<link href="{safe}" color="#3b4fc4">{_t(label)}</link>'


S = {
    "name": ParagraphStyle("name", fontName="Helvetica-Bold", fontSize=20, leading=23, textColor=INK),
    "headline": ParagraphStyle("headline", fontName="Helvetica", fontSize=11.5, leading=15, textColor=ACCENT),
    "contact": ParagraphStyle("contact", fontName="Helvetica", fontSize=8.8, leading=12, textColor=SOFT),
    "h": ParagraphStyle("h", fontName="Helvetica-Bold", fontSize=10, leading=13, textColor=INK, spaceBefore=9, spaceAfter=1),
    "body": ParagraphStyle("body", fontName="Helvetica", fontSize=9.3, leading=12.6, textColor=INK),
    "role": ParagraphStyle("role", fontName="Helvetica-Bold", fontSize=9.8, leading=12.6, textColor=INK),
    "when": ParagraphStyle("when", fontName="Helvetica", fontSize=8.8, leading=12.6, textColor=SOFT, alignment=TA_RIGHT),
    "sub": ParagraphStyle("sub", fontName="Helvetica-Oblique", fontSize=8.8, leading=11.5, textColor=SOFT),
    "bullet": ParagraphStyle("bullet", fontName="Helvetica", fontSize=9.2, leading=12.2, textColor=INK, leftIndent=10, bulletIndent=1),
    "foot": ParagraphStyle("foot", fontName="Helvetica", fontSize=7.4, leading=9, textColor=SOFT),
}


def _heading(text: str) -> list:
    return [Paragraph(_t(text).upper(), S["h"]), HRFlowable(width="100%", thickness=0.6, color=RULE, spaceBefore=1, spaceAfter=4)]


def _row(left: str, right: str, width: float) -> Table:
    t = Table([[Paragraph(left, S["role"]), Paragraph(_t(right), S["when"])]], colWidths=[width * 0.74, width * 0.26])
    t.setStyle(TableStyle([("VALIGN", (0, 0), (-1, -1), "TOP"), ("LEFTPADDING", (0, 0), (-1, -1), 0), ("RIGHTPADDING", (0, 0), (-1, -1), 0), ("TOPPADDING", (0, 0), (-1, -1), 0), ("BOTTOMPADDING", (0, 0), (-1, -1), 0)]))
    return t


def _bullets(items: list[str]) -> list:
    return [Paragraph(_t(b), S["bullet"], bulletText="•") for b in items if b]


def render(cv: dict) -> bytes:
    buf = io.BytesIO()
    h = cv["header"]
    doc = SimpleDocTemplate(
        buf, pagesize=A4, leftMargin=16 * mm, rightMargin=16 * mm, topMargin=14 * mm, bottomMargin=14 * mm,
        title=f"{h['name']} - CV - {cv['role']['label']}", author=h["name"], subject=f"CV for {cv['role']['label']} roles",
        creator="Portfolio CV engine",
    )
    width = doc.width
    story: list = [Paragraph(_t(h["name"]), S["name"]), Paragraph(_t(cv["headline"]), S["headline"]), Spacer(1, 2)]

    contact = [x for x in [_t(h.get("location", "")), _link("mailto:" + h["email"], h["email"]) if h.get("email") else ""] if x]
    for l in h.get("links", []):
        shown = l["url"].split("://", 1)[-1].rstrip("/")
        contact.append(_link(l["url"], shown))
    if cv.get("site"):
        contact.append(_link(cv["site"], cv["site"].split("://", 1)[-1].rstrip("/")))
    story.append(Paragraph("  |  ".join(contact), S["contact"]))

    if cv.get("summary"):
        story += _heading("Summary") + [Paragraph(_t(cv["summary"]), S["body"])]

    if cv["skills"]:
        story += _heading("Skills")
        for g in cv["skills"]:
            story.append(Paragraph(f"<b>{_t(g['group'])}:</b> {_t(', '.join(g['items']))}", S["body"]))

    if cv["experience"]:
        story += _heading("Experience")
        for w in cv["experience"]:
            left = f"{_t(w['role'])}<font name='Helvetica' color='#5a6375'>  ·  {_t(w['org'])}</font>" if w["org"] else _t(w["role"])
            block = [_row(left, w["period"], width)]
            if w.get("summary"):
                block.append(Paragraph(_t(w["summary"]), S["sub"]))
            block += _bullets(w["bullets"])
            block.append(Spacer(1, 4))
            story.append(KeepTogether(block))

    if cv["projects"]:
        story += _heading("Selected projects")
        for p in cv["projects"]:
            title = _link(p["url"], p["title"]) if p.get("url") else _t(p["title"])
            title = f"<font color='#1c2230'>{title}</font>"
            block = [_row(f"<b>{title}</b>", p.get("year", ""), width)]
            if p.get("subtitle"):
                block.append(Paragraph(_t(p["subtitle"]), S["sub"]))
            if p.get("summary"):
                block.append(Paragraph(_t(p["summary"]), S["body"]))
            block += _bullets(p.get("bullets", []))
            block.append(Spacer(1, 4))
            story.append(KeepTogether(block))

    if cv.get("moreRepos"):
        story += _heading("More on GitHub")
        for r in cv["moreRepos"]:
            story.append(Paragraph(f"<b>{_link(r['url'], r['title'])}</b>: {_t(r['summary'])}", S["bullet"], bulletText="•"))

    if cv["education"]:
        story += _heading("Education")
        for e in cv["education"]:
            left = f"{_t(e['role'])}<font name='Helvetica' color='#5a6375'>  ·  {_t(e['org'])}</font>" if e["role"] else _t(e["org"])
            block = [_row(left, e["period"], width)]
            if e.get("note"):
                block.append(Paragraph(_t(e["note"]), S["sub"]))
            story.append(KeepTogether(block + [Spacer(1, 3)]))

    if cv.get("certifications"):
        story += _heading("Certifications")
        for c in cv["certifications"]:
            name = _link(c["url"], c["name"]) if c.get("url") else _t(c["name"])
            extra = ", ".join(x for x in [_t(c.get("by", "")), _t(c.get("when", ""))] if x)
            story.append(Paragraph(f"{name}{' - ' + extra if extra else ''}", S["bullet"], bulletText="•"))

    if cv.get("awards"):
        story += _heading("Awards")
        for a in cv["awards"]:
            story.append(Paragraph(f"<b>{_t(a['title'])}</b>{', ' + _t(a['org']) if a.get('org') else ''}{' (' + _t(a['period']) + ')' if a.get('period') else ''}", S["bullet"], bulletText="•"))

    if cv.get("languages"):
        story += _heading("Languages") + [Paragraph(_t(", ".join(cv["languages"])), S["body"])]

    when = datetime.fromisoformat(cv["generatedAt"]).strftime("%d %b %Y")
    foot = f"Generated {when} from the live portfolio" + (f" at {_t(cv['site'].split('://', 1)[-1].rstrip('/'))}" if cv.get("site") else "")

    def footer(canvas, _doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 7.4)
        canvas.setFillColor(SOFT)
        canvas.drawString(doc.leftMargin, 8 * mm, foot)
        canvas.drawRightString(doc.leftMargin + width, 8 * mm, f"Page {canvas.getPageNumber()}")
        canvas.restoreState()

    doc.build(story, onFirstPage=footer, onLaterPages=footer)
    return buf.getvalue()
