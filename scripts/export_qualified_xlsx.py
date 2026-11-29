"""SureGreet AI -- Zero-Dependency OOXML (.xlsx) Qualified Lead Sheet & Scorecard Builder.

Generates a customized, formula-driven Google Sheets-compatible workbook with:
  1) `Leads` tab: 20 Master columns (A-T) + dynamic rating/scoring/customization columns (U-AH),
     live formulas (=MIN(100,SUM(Z2:AC2)), =IF(U2>=80,...)), conditional formatting,
     data validation dropdowns, frozen black header bar, auto-filter, and tuned column widths.
  2) `Scorecard & Rules` tab: Live COUNTA/COUNTIF/AVERAGE KPI dashboard referencing `Leads!`
     plus full editable 100-Point Qualification Rubric & Sourcing Audit Summary.
"""

from __future__ import annotations

import json
import re
import zipfile
from dataclasses import dataclass
from html import escape
from pathlib import Path
from typing import Any, Sequence

MASTER_20_HEADERS: tuple[str, ...] = (
    "Business Name",
    "Website",
    "Company Size",
    "Industry/Niche",
    "Phone",
    "Additional Phones",
    "City",
    "State",
    "Country",
    "First Name",
    "Last Name",
    "Title",
    "Email",
    "Additional Emails",
    "Decision Maker's Linkedin",
    "Decision Maker's IG/Facebook Profile",
    "Facebook Page",
    "IG Page URL",
    "Running Ads?",
    "Pixel?",
)

CUSTOM_RATING_HEADERS: tuple[str, ...] = (
    "Score (/100)",
    "Grade",
    "Action Protocol",
    "Star Rating",
    "Google Reviews",
    "Fleet & Rep (/25)",
    "Pain & Hours (/35)",
    "Ads & Weather (/20)",
    "Reachability (/20)",
    "GMB Hours",
    "Street Address",
    "Mystery Call Status",
    "Outreach Stage",
    "Founder / Customization Notes",
)

ALL_LEADS_HEADERS: tuple[str, ...] = MASTER_20_HEADERS + CUSTOM_RATING_HEADERS

COLUMN_WIDTHS: tuple[float, ...] = (
    30, 32, 20, 14, 18, 22, 16, 8, 9, 14,
    14, 10, 28, 22, 28, 26, 28, 26, 13, 10,
    13, 12, 44, 12, 15, 16, 17, 17, 17, 22,
    24, 24, 24, 52,
)

MYSTERY_CALL_OPTIONS = '"Pending Dial,Failed (Voicemail / No Answer),Slow Message-Taker,Answered Live (Booked),Disqualified"'
OUTREACH_STAGE_OPTIONS = '"Ready (Not Contacted),Priority #1 Calling,Email Sequence Active,DM Sent,Replied / Interested,Discovery Booked,Closed Won,Disqualified"'
YES_NO_OPTIONS = '"Yes,No"'


@dataclass(frozen=True)
class QualifiedLeadRow:
    """Strongly-typed row payload for the qualified Leads workbook."""

    row20: tuple[str, ...]
    score: int
    grade: str
    rating: float | None
    review_count: int
    fleet_rep: int
    pain_hours: int
    ads_weather: int
    reachability: int
    gmb_hours: str
    street_address: str
    mystery_status: str
    outreach_stage: str
    notes: str

    @classmethod
    def from_dict(cls, payload: dict[str, Any]) -> "QualifiedLeadRow":
        raw20 = [str(v or "") for v in payload.get("row20", [])]
        while len(raw20) < 20:
            raw20.append("")
        raw_rating = payload.get("rating")
        rating: float | None = None
        if raw_rating not in (None, ""):
            try:
                rating = float(raw_rating)
            except (TypeError, ValueError):
                rating = None
        return cls(
            row20=tuple(raw20[:20]),
            score=int(payload.get("score", 0)),
            grade=str(payload.get("grade", "B")),
            rating=rating,
            review_count=int(payload.get("review_count", payload.get("reviewCount", 0))),
            fleet_rep=int(payload.get("fleet_rep", payload.get("fleetRep", 0))),
            pain_hours=int(payload.get("pain_hours", payload.get("painHours", 0))),
            ads_weather=int(payload.get("ads_weather", payload.get("adsWeather", 0))),
            reachability=int(payload.get("reachability", 0)),
            gmb_hours=str(payload.get("gmb_hours", payload.get("gmbHours", ""))),
            street_address=str(payload.get("street_address", payload.get("streetAddress", ""))),
            mystery_status=str(payload.get("mystery_status", payload.get("mysteryStatus", "Pending Dial"))),
            outreach_stage=str(payload.get("outreach_stage", payload.get("outreachStage", "Ready (Not Contacted)"))),
            notes=str(payload.get("notes", "")),
        )


def col_letter(idx_1based: int) -> str:
    """Convert 1-based column index to Excel column letters (e.g. 1->A, 27->AA)."""
    out = ""
    n = idx_1based
    while n > 0:
        n, rem = divmod(n - 1, 26)
        out = chr(65 + rem) + out
    return out


def sanitize_xml_text(value: Any) -> str:
    """Remove invalid XML 1.0 control characters and escape entities safely."""
    cleaned = re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(value if value is not None else ""))
    return escape(cleaned)


def cell_inline(ref: str, value: Any, style_id: int) -> str:
    return f'<c r="{ref}" t="inlineStr" s="{style_id}"><is><t>{sanitize_xml_text(value)}</t></is></c>'


def cell_num(ref: str, value: int | float, style_id: int) -> str:
    return f'<c r="{ref}" s="{style_id}"><v>{value}</v></c>'


def cell_formula(ref: str, formula: str, cached_value: int | float | str, style_id: int, is_str: bool = False) -> str:
    if is_str:
        return (
            f'<c r="{ref}" t="str" s="{style_id}"><f>{escape(formula)}</f>'
            f'<v>{sanitize_xml_text(cached_value)}</v></c>'
        )
    return f'<c r="{ref}" s="{style_id}"><f>{escape(formula)}</f><v>{cached_value}</v></c>'


def build_styles_xml() -> str:
    """Generate clean OOXML styles.xml with black headers, zebra rows, Grade A/B pills, and editable inputs."""
    return """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="8">
    <font><sz val="10"/><color rgb="FF111827"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FF166534"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FF0369A1"/><name val="Arial"/></font>
    <font><b/><sz val="10"/><color rgb="FF0F172A"/><name val="Arial"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>
    <font><b/><sz val="13"/><color rgb="FF0F172A"/><name val="Arial"/></font>
    <font><sz val="10"/><color rgb="FF475569"/><name val="Arial"/></font>
  </fonts>
  <fills count="10">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF000000"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFFFFF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE0F2FE"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
    </border>
    <border>
      <left style="thin"><color rgb="FFF59E0B"/></left>
      <right style="thin"><color rgb="FFF59E0B"/></right>
      <top style="thin"><color rgb="FFF59E0B"/></top>
      <bottom style="thin"><color rgb="FFF59E0B"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="12">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="3" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="4" fillId="7" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="7" fillId="8" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="5" fillId="9" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  </cellXfs>
  <dxfs count="3">
    <dxf><font><b/><color rgb="FF166534"/></font><fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/><bgColor rgb="FFDCFCE7"/></patternFill></fill></dxf>
    <dxf><font><b/><color rgb="FF0369A1"/></font><fill><patternFill patternType="solid"><fgColor rgb="FFE0F2FE"/><bgColor rgb="FFE0F2FE"/></patternFill></fill></dxf>
    <dxf><font><b/><color rgb="FF991B1B"/></font><fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/><bgColor rgb="FFFEE2E2"/></patternFill></fill></dxf>
  </dxfs>
</styleSheet>"""


def build_leads_sheet_xml(rows: Sequence[QualifiedLeadRow]) -> str:
    """Build `Leads` worksheet XML with live rating formulas, dropdowns, and conditional formatting."""
    max_row = max(2, len(rows) + 1)
    max_custom_row = max(100, len(rows) + 50)
    last_col = col_letter(len(ALL_LEADS_HEADERS))

    cols_xml = "".join(
        f'<col min="{idx}" max="{idx}" width="{width}" customWidth="1"/>'
        for idx, width in enumerate(COLUMN_WIDTHS, start=1)
    )

    xml_rows: list[str] = []
    # Row 1: Solid black header, bold white text
    header_cells = "".join(
        cell_inline(f"{col_letter(c)}{1}", title, 1)
        for c, title in enumerate(ALL_LEADS_HEADERS, start=1)
    )
    xml_rows.append(f'<row r="1" ht="28" customHeight="1">{header_cells}</row>')

    for idx, lead in enumerate(rows, start=2):
        zebra_style = 2 if idx % 2 == 0 else 3
        grade_style = 4 if lead.grade == "A" else 5
        grade_label = f"Grade {lead.grade}"
        protocol_cached = (
            "Priority #1: Mystery Call + Cold Call + Custom Email + DM"
            if lead.grade == "A"
            else "Priority #2: Automated 4-Step Email Sequence + DM"
        )

        cells: list[str] = []
        # A-T (cols 1..20)
        for c_idx, val in enumerate(lead.row20, start=1):
            c_ref = f"{col_letter(c_idx)}{idx}"
            if c_idx in (19, 20):  # Running Ads?, Pixel?
                pill_style = 8 if val == "Yes" else 9
                cells.append(cell_inline(c_ref, val, pill_style))
            else:
                cells.append(cell_inline(c_ref, val, zebra_style))

        # U (col 21): Live Total Score formula =MIN(100, SUM(Z{r}:AC{r}))
        cells.append(
            cell_formula(
                f"U{idx}",
                f"MIN(100,SUM(Z{idx}:AC{idx}))",
                lead.score,
                grade_style,
                is_str=False,
            )
        )
        # V (col 22): Live Grade formula =IF(U{r}>=80,"Grade A",IF(U{r}>=60,"Grade B","Grade C"))
        cells.append(
            cell_formula(
                f"V{idx}",
                f'IF(U{idx}>=80,"Grade A",IF(U{idx}>=60,"Grade B","Grade C"))',
                grade_label,
                grade_style,
                is_str=True,
            )
        )
        # W (col 23): Live Priority Protocol formula
        cells.append(
            cell_formula(
                f"W{idx}",
                f'IF(U{idx}>=80,"Priority #1: Mystery Call + Cold Call + Custom Email + DM",IF(U{idx}>=60,"Priority #2: Automated 4-Step Email Sequence + DM","AUTO-DISCARD (<60)"))',
                protocol_cached,
                zebra_style,
                is_str=True,
            )
        )
        # X (col 24): Star Rating
        if lead.rating is not None:
            cells.append(cell_num(f"X{idx}", lead.rating, 6))
        else:
            cells.append(cell_inline(f"X{idx}", "", 6))
        # Y (col 25): Google Reviews
        cells.append(cell_num(f"Y{idx}", lead.review_count, 6))
        # Z..AC (cols 26..29): Editable subscore inputs
        cells.append(cell_num(f"Z{idx}", lead.fleet_rep, 7))
        cells.append(cell_num(f"AA{idx}", lead.pain_hours, 7))
        cells.append(cell_num(f"AB{idx}", lead.ads_weather, 7))
        cells.append(cell_num(f"AC{idx}", lead.reachability, 7))
        # AD..AE: GMB Hours & Street Address
        cells.append(cell_inline(f"AD{idx}", lead.gmb_hours, zebra_style))
        cells.append(cell_inline(f"AE{idx}", lead.street_address, zebra_style))
        # AF..AG: Customizable Mystery Call Status & Outreach Stage dropdown cells
        cells.append(cell_inline(f"AF{idx}", lead.mystery_status, 7))
        cells.append(cell_inline(f"AG{idx}", lead.outreach_stage, 7))
        # AH: Founder Notes
        cells.append(cell_inline(f"AH{idx}", lead.notes, zebra_style))

        xml_rows.append(f'<row r="{idx}" ht="26" customHeight="1">{"".join(cells)}</row>')

    cond_formatting = f"""
  <conditionalFormatting sqref="U2:U{max_custom_row}">
    <cfRule type="cellIs" dxfId="0" priority="1" operator="greaterThanOrEqual"><formula>80</formula></cfRule>
    <cfRule type="cellIs" dxfId="1" priority="2" operator="between"><formula>60</formula><formula>79</formula></cfRule>
    <cfRule type="cellIs" dxfId="2" priority="3" operator="lessThan"><formula>60</formula></cfRule>
  </conditionalFormatting>
  <conditionalFormatting sqref="V2:V{max_custom_row}">
    <cfRule type="cellIs" dxfId="0" priority="4" operator="equal"><formula>"Grade A"</formula></cfRule>
    <cfRule type="cellIs" dxfId="1" priority="5" operator="equal"><formula>"Grade B"</formula></cfRule>
    <cfRule type="cellIs" dxfId="2" priority="6" operator="equal"><formula>"Grade C"</formula></cfRule>
  </conditionalFormatting>
  <conditionalFormatting sqref="AF2:AF{max_custom_row}">
    <cfRule type="cellIs" dxfId="0" priority="7" operator="equal"><formula>"Failed (Voicemail / No Answer)"</formula></cfRule>
    <cfRule type="cellIs" dxfId="2" priority="8" operator="equal"><formula>"Disqualified"</formula></cfRule>
  </conditionalFormatting>
  <conditionalFormatting sqref="AG2:AG{max_custom_row}">
    <cfRule type="cellIs" dxfId="0" priority="9" operator="equal"><formula>"Discovery Booked"</formula></cfRule>
    <cfRule type="cellIs" dxfId="0" priority="10" operator="equal"><formula>"Closed Won"</formula></cfRule>
    <cfRule type="cellIs" dxfId="2" priority="11" operator="equal"><formula>"Disqualified"</formula></cfRule>
  </conditionalFormatting>"""

    validations = f"""
  <dataValidations count="4">
    <dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="AF2:AF{max_custom_row}">
      <formula1>{escape(MYSTERY_CALL_OPTIONS)}</formula1>
    </dataValidation>
    <dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="AG2:AG{max_custom_row}">
      <formula1>{escape(OUTREACH_STAGE_OPTIONS)}</formula1>
    </dataValidation>
    <dataValidation type="list" allowBlank="1" sqref="S2:T{max_custom_row}">
      <formula1>{escape(YES_NO_OPTIONS)}</formula1>
    </dataValidation>
    <dataValidation type="whole" operator="between" allowBlank="0" showInputMessage="1" sqref="Z2:AC{max_custom_row}">
      <formula1>0</formula1><formula2>35</formula2>
    </dataValidation>
  </dataValidations>"""

    return f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="22"/>
  <cols>{cols_xml}</cols>
  <sheetData>{"".join(xml_rows)}</sheetData>
  <autoFilter ref="A1:{last_col}{max_row}"/>{cond_formatting}{validations}
</worksheet>"""


def build_scorecard_sheet_xml(rows: Sequence[QualifiedLeadRow]) -> str:
    """Build live-formula `Scorecard & Rules` tab referencing `Leads!` for KPI tracking & customization."""
    grade_a = sum(1 for r in rows if r.grade == "A")
    grade_b = sum(1 for r in rows if r.grade == "B")
    avg_score = round(sum(r.score for r in rows) / max(1, len(rows)), 1)
    with_email = sum(1 for r in rows if r.row20[12].strip())
    running_ads = sum(1 for r in rows if r.row20[18].strip() == "Yes")

    xml_rows: list[str] = []
    # Title banner row 1
    xml_rows.append(
        '<row r="1" ht="30" customHeight="1">'
        + cell_inline("A1", "SUREGREET AI -- LEAD QUALIFICATION SCORECARD & RUBRIC CONTROLS", 10)
        + cell_inline("B1", "", 10)
        + cell_inline("C1", "", 10)
        + cell_inline("D1", "", 10)
        + "</row>"
    )
    xml_rows.append(
        '<row r="2" ht="24" customHeight="1">'
        + cell_inline("A2", "KPI Metric (Live from Leads Tab)", 1)
        + cell_inline("B2", "Live Count / Value", 1)
        + cell_inline("C2", "Target / Benchmark", 1)
        + cell_inline("D2", "Customization Guide", 1)
        + "</row>"
    )

    kpis: list[tuple[str, str, int | float, str, str, int]] = [
        ("Total Qualified Leads (Grade A + B)", "COUNTA(Leads!A2:A200)", len(rows), "Only >=60 pts kept", "Auto-excludes 77 Carmel & 40 Harvey discards", 11),
        ("Grade A (80-100) -- Priority #1", 'COUNTIF(Leads!V2:V200,"Grade A")', grade_a, "Mystery Call + Dial + Custom Email + DM", "Bump Pain/Hours (+15) in col AA after failed test dial to promote B->A", 4),
        ("Grade B (60-79) -- Priority #2", 'COUNTIF(Leads!V2:V200,"Grade B")', grade_b, "4-Step Automated Email + DM", "Yellow cells (cols Z-AC, AF-AG) recalculate Score & Grade automatically", 5),
        ("Average Qualified Lead Score (/100)", "IFERROR(ROUND(AVERAGE(Leads!U2:U200),1),0)", avg_score, ">= 65.0", "Updates dynamically as you log Mystery Call results", 11),
        ("Leads With Verified Email", 'COUNTIF(Leads!M2:M200,"?*")', with_email, "Email Outreach Ready", "Leads without emails are phone-first / LinkedIn / FB DM targets", 11),
        ("Leads Running Paid Ads", 'COUNTIF(Leads!S2:S200,"Yes")', running_ads, "High Urgency (+15 pts)", "Proven active ad spend (missed calls burn live ad budget)", 8),
        ("Discovery Calls Booked", 'COUNTIF(Leads!AG2:AG200,"Discovery Booked")', 0, "Weekly Target: 5+ Demos", "Update col AG Outreach Stage dropdown as replies come in", 4),
    ]

    for idx, (label, formula, cached, bench, note, val_style) in enumerate(kpis, start=3):
        xml_rows.append(
            f'<row r="{idx}" ht="24" customHeight="1">'
            + cell_inline(f"A{idx}", label, 2)
            + cell_formula(f"B{idx}", formula, cached, val_style, is_str=False)
            + cell_inline(f"C{idx}", bench, 2)
            + cell_inline(f"D{idx}", note, 2)
            + "</row>"
        )

    # Blank spacer row 10, then Rubric Reference Rows 11-24
    xml_rows.append('<row r="10" ht="16" customHeight="1"/>')
    xml_rows.append(
        '<row r="11" ht="26" customHeight="1">'
        + cell_inline("A11", "Scoring Category / Gate", 1)
        + cell_inline("B11", "Max Points", 1)
        + cell_inline("C11", "Exact Rule", 1)
        + cell_inline("D11", "Editable Column in Leads Tab", 1)
        + "</row>"
    )

    rubric_rows: list[tuple[str, str, str, str]] = [
        ("Part 1: Instant Disqualifiers", "0 (Auto-Reject)", "<15 or >500 reviews | <4.0* | No phone / broken / parked / 404 website | Inactive >6 mo | PE / Franchise / Broker | Wrong category", "Already filtered out (77 Carmel + 40 Harvey removed)"),
        ("1. Fleet Size & Reputation", "25 pts", "20-250 rev (+15), 251-500 (+8), 15-19 (+5) | 4.5-5.0* (+10), 4.0-4.4* (+5)", "Col Z (Fleet & Rep /25)"),
        ("2. Pain & After-Hours Leaks", "35 pts", "Closed 5/6 PM or weekends (+15) | Static web form (+10) | Voicemail complaints (+10) | Failed Mystery Call (+15, cap 35)", "Col AA (Pain & Hours /35) & Col AF"),
        ("3. Paid Ads & Seasonal Weather", "20 pts", "Sponsored / LSA / Google or FB Pixel (+15) | Freeze or Peak Heat market (+5)", "Col AB (Ads & Weather /20)"),
        ("4. Reachability & Legitimacy", "20 pts", "Local area code (+10) | Street address + truck/team photos (+5) | Clean domain email + owner name (+5)", "Col AC (Reachability /20)"),
        ("Cleanup Summary (Nov 29, 2026)", "Summary", "Raw Carmel GMB: 90 total -> 13 Kept (2 Grade A, 11 Grade B), 5 Grade C (<60), 72 Part-1 Rejects | Legacy Harvey: 0/40 Qualified", "Redundant un-qualified Drive sheets moved to Bin"),
    ]
    for offset, (cat, pts, rule, col_map) in enumerate(rubric_rows, start=12):
        st = 2 if offset % 2 == 0 else 3
        xml_rows.append(
            f'<row r="{offset}" ht="28" customHeight="1">'
            + cell_inline(f"A{offset}", cat, st)
            + cell_inline(f"B{offset}", pts, 6)
            + cell_inline(f"C{offset}", rule, st)
            + cell_inline(f"D{offset}", col_map, st)
            + "</row>"
        )

    return f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
  <sheetFormatPr defaultRowHeight="22"/>
  <cols>
    <col min="1" max="1" width="36" customWidth="1"/>
    <col min="2" max="2" width="22" customWidth="1"/>
    <col min="3" max="3" width="52" customWidth="1"/>
    <col min="4" max="4" width="56" customWidth="1"/>
  </cols>
  <sheetData>{"".join(xml_rows)}</sheetData>
</worksheet>"""


def write_qualified_xlsx(leads: Sequence[QualifiedLeadRow], output_path: Path) -> Path:
    """Create a complete multi-sheet OOXML .xlsx file at `output_path`."""
    output_path.parent.mkdir(parents=True, exist_ok=True)

    content_types = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>"""

    root_rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>"""

    workbook_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Leads" sheetId="1" r:id="rId1"/>
    <sheet name="Scorecard &amp; Rules" sheetId="2" r:id="rId2"/>
  </sheets>
  <calcPr fullCalcOnLoad="1"/>
</workbook>"""

    workbook_rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>"""

    with zipfile.ZipFile(output_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("xl/workbook.xml", workbook_xml)
        zf.writestr("xl/_rels/workbook.xml.rels", workbook_rels)
        zf.writestr("xl/styles.xml", build_styles_xml())
        zf.writestr("xl/worksheets/sheet1.xml", build_leads_sheet_xml(leads))
        zf.writestr("xl/worksheets/sheet2.xml", build_scorecard_sheet_xml(leads))

    return output_path


def build_from_json(json_path: Path, xlsx_paths: Sequence[Path]) -> int:
    """Load enriched lead JSON and write styled .xlsx files to each target path."""
    raw_items: list[dict[str, Any]] = json.loads(json_path.read_text(encoding="utf-8"))
    rows = [QualifiedLeadRow.from_dict(item) for item in raw_items if int(item.get("score", 0)) >= 60]
    for dest in xlsx_paths:
        write_qualified_xlsx(rows, dest)
    return len(rows)


if __name__ == "__main__":
    base = Path(r"C:\Users\user\.gemini\antigravity\brain\b30c3b41-28e0-4f3e-a79b-9ca213f456e3")
    json_src = base / "scratch" / "qualified_enriched.json"
    if json_src.exists():
        count = build_from_json(
            json_src,
            [
                base / "scratch" / "SureGreet_AI_Lead_Sourcing_Sheet.xlsx",
                base / "browser_sandbox" / "uploads" / "SureGreet_AI_Lead_Sourcing_Sheet.xlsx",
            ],
        )
        print(f"Generated custom SureGreet_AI_Lead_Sourcing_Sheet.xlsx with {count} qualified Grade A/B leads.")
