"""Exercise the bundled Office libraries with editable files and an older template."""

from hashlib import sha256
from pathlib import Path
import subprocess
import sys
from zipfile import ZipFile


packages, fixtures, workspace, soffice, workflow = (Path(arg) for arg in sys.argv[1:])
sys.path.insert(0, str(packages))

from docx import Document
from docx.oxml.ns import qn
from lxml import etree
from openpyxl import load_workbook
from PIL import Image
from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE
from pptx.util import Inches
import pandas as pd
import xlsxwriter


def digest(path):
    return sha256(path.read_bytes()).digest()


def word():
    source = fixtures / "complex-existing.docx"
    original = digest(source)
    document = Document(source)
    assert any("中文段落" in paragraph.text for paragraph in document.paragraphs)
    document.add_page_break()
    run = document.add_paragraph("第二页 Office Runtime").runs[0]
    run.font.name = "Noto Sans CJK SC"
    run._element.get_or_add_rPr().rFonts.set(qn("w:eastAsia"), "Noto Sans CJK SC")
    output = workspace / "runtime-smoke.docx"
    document.save(output)
    reopened = Document(output)
    assert reopened.paragraphs[-1].text == "第二页 Office Runtime"
    assert reopened.tables[0].cell(1, 1).text == "128"
    assert digest(source) == original

    generated = Document()
    generated.add_heading("Generated Word document", level=1)
    generated.save(workspace / "generated.docx")
    assert Document(workspace / "generated.docx").paragraphs[0].style.name == "Heading 1"


def excel():
    source = fixtures / "complex-existing.xlsx"
    original = digest(source)
    assert load_workbook(source, data_only=True).active["B4"].value == 25
    totals = pd.DataFrame({"amount": [12, 16]})
    workbook = load_workbook(source)
    sheet = workbook.active
    assert sheet["B4"].value == "=SUM(B2:B3)" and len(sheet._charts) == 1
    sheet["B2"] = int(totals["amount"].iloc[0])
    sheet["B3"] = int(totals["amount"].iloc[1])
    edited = workspace / "edited.xlsx"
    output = workspace / "runtime-smoke.xlsx"
    workbook.save(edited)
    subprocess.run([
        sys.executable, "-I", "-B", str(workflow), "recalculate",
        "--soffice", str(soffice), str(edited), str(output),
    ], check=True)
    reopened = load_workbook(output)
    assert reopened.active["B4"].value == "=SUM(B2:B3)"
    assert load_workbook(output, data_only=True).active["B4"].value == int(totals["amount"].sum())
    assert len(reopened.active._charts) == 1
    with ZipFile(edited) as original_parts, ZipFile(output) as recalculated_parts:
        for part in original_parts.namelist():
            if "/charts/" in part or part == "xl/styles.xml":
                assert original_parts.read(part) == recalculated_parts.read(part)
    assert digest(source) == original

    generated = workspace / "generated.xlsx"
    with xlsxwriter.Workbook(generated) as book:
        sheet = book.add_worksheet()
        sheet.write("A1", 2)
        sheet.write_formula("A2", "=A1+1", None, 3)
    assert load_workbook(generated, data_only=True).active["A2"].value == 3

    print_copy = workspace / "print-area.xlsx"
    subprocess.run([
        sys.executable, "-I", "-B", str(workflow), "select-sheet",
        "--sheet", reopened.active.title, "--range", "A1:B4", str(output), str(print_copy),
    ], check=True)
    assert "$A$1:$B$4" in load_workbook(print_copy).active.print_area


def powerpoint():
    deck = Presentation()
    slide = deck.slides.add_slide(deck.slide_layouts[5])
    slide.shapes.title.text = "Generated slide"
    data = CategoryChartData()
    data.categories = ["First", "Second"]
    data.add_series("Income", (12, 16))
    slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(1), Inches(2), Inches(6), Inches(3), data)
    slide.notes_slide.notes_text_frame.text = "Keep the original notes."
    generated = workspace / "generated.pptx"
    deck.save(generated)
    edited = Presentation(generated)
    edited.slides[0].shapes.title.text_frame.paragraphs[0].runs[0].text = "Edited editable slide"
    second = edited.slides.add_slide(edited.slide_layouts[5])
    second.shapes.title.text = "Hidden slide"
    second._element.set("show", "0")
    output = workspace / "runtime-smoke.pptx"
    edited.save(output)
    reopened = Presentation(output)
    assert len(reopened.slides) == 2
    assert reopened.slides[0].shapes.title.text == "Edited editable slide"
    assert reopened.slides[0].notes_slide.notes_text_frame.text == "Keep the original notes."
    chart = next(shape.chart for shape in reopened.slides[0].shapes if shape.has_chart)
    assert chart.series[0].values == (12, 16)


Image.new("RGB", (1, 1))
etree.fromstring(b"<runtime/>")
word()
excel()
powerpoint()
