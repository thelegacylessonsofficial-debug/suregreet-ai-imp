"""SureGreet AI -- Typed Google Maps Raw Scraper CSV Normalizer & Part-1 Pre-Filter."""

from __future__ import annotations

import csv
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Sequence
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

TOLL_FREE_PREFIXES: frozenset[str] = frozenset({"800", "888", "877", "866", "855", "844", "833"})

PE_OR_FRANCHISE_RE = re.compile(
    r"\b(?:apex\s*service\s*partners|turnpoint|champions?\s+group|service\s*champions|"
    r"wrench\s*group|ars\.com|service\s+experts|roto[-\s]?rooter|one\s+hour\s+(?:heating|air|ac)|"
    r"aireserv|aire\s+serv|peterman\s*brothers|williamscomfortair|summersphc|varsity\s*zone|"
    r"stanley\s+steemer|daikin\s+applied|homedepot\.com|the\s+home\s+depot)\b",
    re.IGNORECASE,
)

WRONG_CATEGORY_RE = re.compile(
    r"\b(?:heating\s+equipment\s+supplier|plumbing\s+supply\s+store|equipment\s+supplier|"
    r"appliance\s+repair\s+service|home\s+inspector|property\s+maintenance|"
    r"carpet\s+cleaning\s+service|consultant|wholesale\s+supply|parts\s+distributor)\b",
    re.IGNORECASE,
)

PHONE_RE = re.compile(r"^(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}$")
STREET_RE = re.compile(
    r"(?:\d+\s+[A-Za-z]|\b(?:Dr|St|Rd|Ave|Blvd|Ln|Ct|Way|Pass)\b)", re.IGNORECASE
)
UTM_PARAM_RE = re.compile(r"^(?:utm_|se_campaign|cid|gclid|fbclid)", re.IGNORECASE)


@dataclass(frozen=True)
class RawGmapsLead:
    """Normalized record parsed from an Instant Data Scraper Google Maps export."""

    row_num: int
    business_name: str
    rating: float | None
    review_count: int
    category: str
    street_address: str
    gmb_hours: str
    phone: str
    website: str
    is_sponsored: bool
    city_hint: str
    maps_url: str


@dataclass(frozen=True)
class PreFilterResult:
    """Part-1 pre-filter outcome for a normalized Google Maps row."""

    passed_part1: bool
    reject_reasons: tuple[str, ...]
    closed_weekends_or_5pm: bool
    has_local_phone: bool


def strip_tracking_params(raw_url: str) -> str:
    """Remove UTM/GCLID parameters from non-redirect contractor URLs."""
    cleaned = raw_url.strip()
    if not cleaned or "google.com/aclk" in cleaned:
        return cleaned
    try:
        parsed = urlparse(cleaned)
    except ValueError:
        return cleaned
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return cleaned
    kept = [(k, v) for k, v in parse_qsl(parsed.query, keep_blank_values=True) if not UTM_PARAM_RE.match(k)]
    return urlunparse(parsed._replace(query=urlencode(kept)))


def parse_review_count(raw_cell: str) -> int:
    """Convert Sheets negative-parenthesis integers like '-6,767' into positive review counts."""
    digits = raw_cell.strip().replace(",", "").lstrip("-")
    if digits.isdigit():
        return int(digits)
    return 0


def parse_gmaps_row(cells: Sequence[str], row_num: int) -> RawGmapsLead | None:
    """Parse one raw row from an Instant Data Scraper CSV, skipping blank/header rows."""
    if len(cells) < 6:
        return None
    maps_url = cells[0].strip()
    if not maps_url.startswith("http") or "hfpxzc" in maps_url:
        return None

    fallback_title = re.sub(r"\s*·\s*Visited link$", "", cells[1].strip(), flags=re.IGNORECASE)
    business_name = cells[2].strip() or fallback_title

    raw_rating = cells[3].strip()
    rating: float | None = None
    if raw_rating:
        try:
            rating = float(raw_rating)
        except ValueError:
            rating = None

    review_count = parse_review_count(cells[4])
    category = cells[5].strip()

    phone = ""
    website = ""
    is_sponsored = False
    street_address = ""
    hours_status = ""
    hours_detail = ""

    for val in (c.strip() for c in cells[6:] if c.strip()):
        if val.startswith(("http://", "https://")):
            if "gstatic.com/local/servicebusiness" in val:
                continue
            if "google.com/aclk" in val:
                is_sponsored = True
                if not website:
                    website = val
            else:
                website = strip_tracking_params(val)
            continue
        if PHONE_RE.match(val):
            phone = val
            continue
        if val.lower() in {"open 24 hours", "open", "closed"}:
            hours_status = val
            continue
        if re.match(r"^(?:·\s*)?(?:Opens|Closes)\s+", val, flags=re.IGNORECASE):
            hours_detail = re.sub(r"^·\s*", "", val)
            continue
        if val in {"·", "Website", "Directions", "\ue80b", "\ue52e", "\ue974"}:
            continue
        if val in {"On-site services", "Online estimates", "In-store shopping", "On-site services not available"}:
            continue
        if val.startswith('"') or len(val) > 55:
            continue
        if STREET_RE.search(val) and not street_address:
            street_address = val

    gmb_hours = f"{hours_status} {hours_detail}".strip()
    city_hint = infer_city_hint(business_name, website, street_address)

    return RawGmapsLead(
        row_num=row_num,
        business_name=business_name,
        rating=rating,
        review_count=review_count,
        category=category,
        street_address=street_address,
        gmb_hours=gmb_hours,
        phone=phone,
        website=website,
        is_sponsored=is_sponsored,
        city_hint=city_hint,
        maps_url=maps_url,
    )


def infer_city_hint(name: str, website: str, street_address: str) -> str:
    """Infer Central Indiana service city when known from name, URL, or street."""
    hay = f"{name} {website} {street_address}".lower()
    if "fishers" in hay:
        return "Fishers, IN"
    if "noblesville" in hay:
        return "Noblesville, IN"
    if "westfield" in hay:
        return "Westfield, IN"
    if "lawrence" in hay:
        return "Lawrence, IN"
    if "indianapolis" in hay or "indy" in hay:
        return "Indianapolis, IN"
    return "Carmel, IN"


def is_toll_free(phone: str) -> bool:
    """Return True if a North American number uses a toll-free area code."""
    digits = re.sub(r"\D", "", phone)
    if len(digits) == 11 and digits.startswith("1"):
        digits = digits[1:]
    return len(digits) == 10 and digits[:3] in TOLL_FREE_PREFIXES


def prefilter_gmaps_lead(lead: RawGmapsLead) -> PreFilterResult:
    """Evaluate fast Part-1 metadata gates before any outbound HTTP scrape."""
    reasons: list[str] = []
    if lead.review_count < 15:
        reasons.append(f"Review count {lead.review_count} < 15")
    elif lead.review_count > 500:
        reasons.append(f"Review count {lead.review_count} > 500")

    if lead.rating is not None and lead.rating < 4.0:
        reasons.append(f"Rating {lead.rating} < 4.0")
    if not lead.phone:
        reasons.append("No phone number found")
    if not lead.website:
        reasons.append("No website URL on GMB listing")
    if WRONG_CATEGORY_RE.search(lead.category):
        reasons.append(f"Wrong GMB category: {lead.category}")
    if PE_OR_FRANCHISE_RE.search(f"{lead.business_name} {lead.website}"):
        reasons.append("Matched PE / Franchise blocklist")

    closed_signal = bool(
        re.search(r"\bClosed\b", lead.gmb_hours, flags=re.IGNORECASE)
        and re.search(r"(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|\d+\s*AM)", lead.gmb_hours, flags=re.IGNORECASE)
    ) or bool(re.search(r"Closes?\s+(?:5|6)(?::00)?\s*PM", lead.gmb_hours, flags=re.IGNORECASE))

    return PreFilterResult(
        passed_part1=len(reasons) == 0,
        reject_reasons=tuple(reasons),
        closed_weekends_or_5pm=closed_signal,
        has_local_phone=bool(lead.phone) and not is_toll_free(lead.phone),
    )


def load_raw_gmaps_csv(csv_path: Path) -> list[RawGmapsLead]:
    """Read and normalize every Google Maps listing row from a CSV file."""
    leads: list[RawGmapsLead] = []
    with csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.reader(handle)
        for row_num, cells in enumerate(reader, start=1):
            parsed = parse_gmaps_row(cells, row_num)
            if parsed is not None:
                leads.append(parsed)
    return leads
