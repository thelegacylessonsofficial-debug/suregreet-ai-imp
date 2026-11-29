"""Unit tests for export_qualified_xlsx.py OOXML builder."""

from __future__ import annotations

import sys
import tempfile
import unittest
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))

from export_qualified_xlsx import (
    ALL_LEADS_HEADERS,
    QualifiedLeadRow,
    col_letter,
    write_qualified_xlsx,
)


class ExportQualifiedXlsxTests(unittest.TestCase):
    def test_col_letter_mapping(self) -> None:
        self.assertEqual(col_letter(1), "A")
        self.assertEqual(col_letter(20), "T")
        self.assertEqual(col_letter(21), "U")
        self.assertEqual(col_letter(34), "AH")

    def test_generated_xlsx_contains_valid_xml_formulas_and_validations(self) -> None:
        sample = [
            QualifiedLeadRow(
                row20=("Sample HVAC",) + ("https://samplehvac.com",) + ("",) * 16 + ("Yes", "Yes"),
                score=85,
                grade="A",
                rating=4.9,
                review_count=120,
                fleet_rep=25,
                pain_hours=25,
                ads_weather=20,
                reachability=15,
                gmb_hours="Closed Opens 8 AM Mon",
                street_address="100 Main St",
                mystery_status="Pending Dial",
                outreach_stage="Priority #1 Calling",
                notes="Top Grade A prospect",
            )
        ]
        with tempfile.TemporaryDirectory() as tmpdir:
            out = Path(tmpdir) / "test.xlsx"
            write_qualified_xlsx(sample, out)
            self.assertTrue(out.exists())

            with zipfile.ZipFile(out, "r") as zf:
                names = set(zf.namelist())
                self.assertIn("xl/worksheets/sheet1.xml", names)
                self.assertIn("xl/worksheets/sheet2.xml", names)
                sheet1_xml = zf.read("xl/worksheets/sheet1.xml").decode("utf-8")
                sheet2_xml = zf.read("xl/worksheets/sheet2.xml").decode("utf-8")
                styles_xml = zf.read("xl/styles.xml").decode("utf-8")

                # Parse all XML documents strictly to verify well-formedness
                ET.fromstring(sheet1_xml)
                ET.fromstring(sheet2_xml)
                ET.fromstring(styles_xml)

                self.assertEqual(len(ALL_LEADS_HEADERS), 34)
                self.assertIn("MIN(100,SUM(Z2:AC2))", sheet1_xml)
                self.assertIn("dataValidations", sheet1_xml)
                self.assertIn("conditionalFormatting", sheet1_xml)
                self.assertIn("COUNTA(Leads!A2:A200)", sheet2_xml)


if __name__ == "__main__":
    unittest.main()
