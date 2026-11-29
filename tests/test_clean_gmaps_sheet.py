"""Unit tests for clean_gmaps_sheet.py."""

from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from clean_gmaps_sheet import (
    RawGmapsLead,
    is_toll_free,
    load_raw_gmaps_csv,
    parse_gmaps_row,
    parse_review_count,
    prefilter_gmaps_lead,
    strip_tracking_params,
)


class CleanGmapsSheetTests(unittest.TestCase):
    def test_parse_review_count_handles_negative_parenthesis_format(self) -> None:
        self.assertEqual(parse_review_count("-6,767"), 6767)
        self.assertEqual(parse_review_count("-734"), 734)
        self.assertEqual(parse_review_count(""), 0)

    def test_strip_tracking_params_keeps_aclk_and_removes_utm(self) -> None:
        cleaned = strip_tracking_params(
            "https://nardcoheating.com/service-areas/carmel/?utm_source=google-gbp&utm_medium=organic&keep=1"
        )
        self.assertEqual(cleaned, "https://nardcoheating.com/service-areas/carmel/?keep=1")
        aclk = "https://www.google.com/aclk?sa=L&utm_source=g"
        self.assertEqual(strip_tracking_params(aclk), aclk)

    def test_parse_and_prefilter_gmaps_rows(self) -> None:
        raw_row = [
            "https://www.google.com/maps/place/Dutch/data=!1",
            "Dutch Heating and Cooling",
            "Dutch Heating and Cooling",
            "4.8",
            "-38",
            "HVAC contractor",
            "·",
            "215 S 10th St",
            "Closed",
            "·",
            "+1 317-399-7839",
            "https://www.dutchheatingandcooling.com/?utm_source=google",
            "· Opens 12 AM Mon",
        ]
        lead = parse_gmaps_row(raw_row, 63)
        self.assertIsNotNone(lead)
        assert lead is not None
        self.assertEqual(lead.review_count, 38)
        self.assertEqual(lead.rating, 4.8)
        self.assertEqual(lead.street_address, "215 S 10th St")
        self.assertEqual(lead.website, "https://www.dutchheatingandcooling.com/")

        verdict = prefilter_gmaps_lead(lead)
        self.assertTrue(verdict.passed_part1)
        self.assertTrue(verdict.closed_weekends_or_5pm)
        self.assertTrue(verdict.has_local_phone)

    def test_prefilter_rejects_wrong_category_and_toll_free(self) -> None:
        supplier = RawGmapsLead(
            row_num=36,
            business_name="Lee Supply Carmel",
            rating=4.0,
            review_count=81,
            category="Heating equipment supplier",
            street_address="415 W Carmel Dr",
            gmb_hours="Closed Opens 7:30 AM Mon",
            phone="+1 800-844-4434",
            website="https://www.gotolee.com/",
            is_sponsored=False,
            city_hint="Carmel, IN",
            maps_url="https://maps.google.com/?q=1",
        )
        res = prefilter_gmaps_lead(supplier)
        self.assertFalse(res.passed_part1)
        self.assertFalse(res.has_local_phone)
        self.assertTrue(is_toll_free("+1 800-844-4434"))

    def test_load_csv_ignores_scraper_header_and_blank_rows(self) -> None:
        csv_body = (
            "Business Name,Website,Company Size\n"
            "hfpxzc href,xxVWCe,qBF1Pd\n"
            ",,\n"
            "https://www.google.com/maps/place/Test,Test HVAC,Test HVAC,4.9,-50,HVAC contractor,500 E Main St,+1 317-555-0199,https://testhvac.com/\n"
        )
        with tempfile.TemporaryDirectory() as tmpdir:
            csv_file = Path(tmpdir) / "sample.csv"
            csv_file.write_text(csv_body, encoding="utf-8")
            rows = load_raw_gmaps_csv(csv_file)
            self.assertEqual(len(rows), 1)
            self.assertEqual(rows[0].business_name, "Test HVAC")


if __name__ == "__main__":
    unittest.main()
