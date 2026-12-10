"""Exercise the four packaged Skill workflows with the Runtime's offline tools."""

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile

import pdfplumber
import pikepdf
import pypandoc
import pypdfium2
from PIL import Image, ImageDraw, ImageFont
from pypdf import PdfReader, PdfWriter
from reportlab.pdfgen.canvas import Canvas


def run(*args, env=None):
    result = subprocess.run(args, capture_output=True, encoding="utf-8", errors="replace", timeout=120, env=env)
    if result.returncode:
        raise RuntimeError(f"{args[0]} {args[1]} exited {result.returncode}\n{result.stdout}\n{result.stderr}")
    return result.stdout


def skill(root, script, *args):
    return run(sys.executable, "-B", root / "scripts" / script, *args)


def office_helpers(root, command):
    paths = [os.environ.get("PYTHONPATH"), str(root / "scripts")]
    env = {**os.environ, "PYTHONPATH": os.pathsep.join(path for path in paths if path)}
    run(sys.executable, "-B", "-c", """
from pathlib import Path
from zipfile import ZipFile
from office.helpers import rezip, safe_extract
""" + command, env=env)


def docx(root, node):
    run(node, "-e", """
      const fs = require('node:fs');
      const { Document, Paragraph, Packer } = require('docx');
      const doc = new Document({ sections: [{ children: [new Paragraph('Reviewed contract')] }] });
      Packer.toBuffer(doc).then(bytes => fs.writeFileSync('source.docx', bytes));
    """)
    assert "Reviewed contract" in pypandoc.convert_file("source.docx", "markdown", format="docx")
    office_helpers(root, "safe_extract(ZipFile('source.docx'), Path('word-unpacked'))")
    skill(root, "comment.py", "word-unpacked", "Verify date and signature", "--id", "0")
    document = Path("word-unpacked/word/document.xml")
    body = document.read_text(encoding="utf-8").replace(
        "</w:p>",
        '<w:commentRangeStart w:id="0"/>'
        '<w:ins w:id="1" w:author="Reviewer" w:date="2026-01-01T00:00:00Z">'
        '<w:r><w:t>Approved revision</w:t></w:r></w:ins>'
        '<w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r>'
        '<w:del w:id="2" w:author="Reviewer" w:date="2026-01-01T00:00:00Z">'
        '<w:r><w:delText>Obsolete revision</w:delText></w:r></w:del></w:p>'
        '<w:p><w:pPr><w:rPr><w:del w:id="3" w:author="Reviewer" w:date="2026-01-01T00:00:00Z"/>'
        '</w:rPr></w:pPr><w:r><w:t xml:space="preserve">Joined </w:t></w:r></w:p>'
        '<w:p><w:r><w:t>paragraph</w:t></w:r></w:p>',
        1,
    )
    document.write_text(body, encoding="utf-8")
    office_helpers(root, "rezip(Path('word-unpacked'), Path('reviewed.docx'))")
    skill(root, "office/validate.py", "reviewed.docx", "--original", "source.docx")
    with ZipFile("reviewed.docx") as package:
        assert b"Verify date and signature" in package.read("word/comments.xml")
    skill(root, "accept_changes.py", "reviewed.docx", "accepted.docx")
    with ZipFile("accepted.docx") as package:
        body = package.read("word/document.xml")
        assert b"Approved revision" in body and b"<w:ins " not in body
        assert b"Obsolete revision" not in body and b"<w:del " not in body
        assert b'<w:commentReference w:id="0"/>' in body
        assert b"Verify date and signature" in package.read("word/comments.xml")
    skill(root, "office/validate.py", "accepted.docx")
    skill(root, "office/soffice.py", "--headless", "--convert-to", "pdf", "accepted.docx")
    rendered = run("pdftotext", "accepted.pdf", "-")
    assert "Approved revision" in rendered and "Joined paragraph" in rendered


def xlsx(root):
    import openpyxl
    from openpyxl.chart import BarChart, Reference

    book = openpyxl.Workbook()
    sheet = book.active
    sheet.append(["Quarter", "Sales"])
    sheet.append(["Q1", 10])
    sheet.append(["Q2", 15])
    sheet["B4"] = "=SUM(B2:B3)"
    chart = BarChart()
    chart.add_data(Reference(sheet, min_col=2, min_row=1, max_row=3), titles_from_data=True)
    sheet.add_chart(chart, "D1")
    book.save("sales.xlsx")
    edited = openpyxl.load_workbook("sales.xlsx")
    edited.active["B2"] = 12
    edited.calculation.calcMode = "manual"
    edited.calculation.fullCalcOnLoad = False
    edited.save("updated-sales.xlsx")
    with ZipFile("updated-sales.xlsx") as original, ZipFile("stale-sales.xlsx", "w") as stale:
        for entry in original.infolist():
            data = original.read(entry)
            if entry.filename == "xl/worksheets/sheet1.xml":
                data = data.replace(b"<f>SUM(B2:B3)</f><v></v>", b"<f>SUM(B2:B3)</f><v>25</v>")
            stale.writestr(entry, data)
    assert openpyxl.load_workbook("stale-sales.xlsx", data_only=True).active["B4"].value == 25
    report = json.loads(skill(root, "recalc.py", "stale-sales.xlsx"))
    assert report.get("status") == "success", report
    assert openpyxl.load_workbook("stale-sales.xlsx", data_only=True).active["B4"].value == 27
    calculated = openpyxl.load_workbook("stale-sales.xlsx")
    assert calculated.active["B4"].value == "=SUM(B2:B3)"
    assert calculated.calculation.calcMode == "manual"
    with ZipFile("stale-sales.xlsx") as result:
        assert "xl/charts/chart1.xml" in result.namelist()


def pptx(root, node):
    run(node, "-e", """
      const PptxGenJS = require('pptxgenjs');
      const deck = new PptxGenJS();
      const slide = deck.addSlide();
      slide.addText('Quarterly sales', { x: 1, y: 1, w: 6, h: 0.8, isTextBox: true });
      slide.addNotes('Explain the Q2 forecast');
      deck.writeFile({ fileName: 'sales.pptx' });
    """)
    office_helpers(root, "safe_extract(ZipFile('sales.pptx'), Path('slides-unpacked'))")
    skill(root, "add_slide.py", "slides-unpacked", "slide1.xml")
    slide = Path("slides-unpacked/ppt/slides/slide2.xml")
    slide.write_text(slide.read_text(encoding="utf-8").replace("Quarterly sales", "Annual sales"), encoding="utf-8")
    skill(root, "clean.py", "slides-unpacked")
    office_helpers(root, "rezip(Path('slides-unpacked'), Path('edited.pptx'))")
    skill(root, "office/validate.py", "edited.pptx", "--original", "sales.pptx")
    text = skill(root, "slide_text.py", "edited.pptx")
    assert all(s in text for s in ("Quarterly sales", "Annual sales", "Explain the Q2 forecast")), text
    skill(root, "thumbnail.py", "edited.pptx", "edited-thumbs")
    with Image.open("edited-thumbs.jpg") as thumb:
        thumb.verify()


def pdf(root, node, font):
    form = Canvas("form.pdf")
    form.drawString(80, 720, "Name of reviewer")
    form.acroForm.textfield(name="reviewer", x=80, y=685, width=170, height=20)
    form.showPage()
    form.save()
    skill(root, "extract_form_field_info.py", "form.pdf", "fields.json")
    fields = Path("fields.json")
    descriptions = json.loads(fields.read_text(encoding="utf-8"))
    descriptions[0]["value"] = "Dana"
    fields.write_text(json.dumps(descriptions), encoding="utf-8")
    skill(root, "fill_fillable_fields.py", "form.pdf", fields, "filled.pdf")
    assert PdfReader("filled.pdf").get_fields()["reviewer"]["/V"] == "Dana"

    paper = Canvas("paper-form.pdf", pagesize=(612, 792))
    paper.drawString(35, 700, "Name")
    paper.rect(100, 682, 180, 32, fill=0)
    paper.save()
    fields.write_text(json.dumps({
        "pages": [{"page_number": 1, "pdf_width": 612, "pdf_height": 792}],
        "form_fields": [{
            "page_number": 1, "description": "Name entry", "field_label": "Name",
            "label_bounding_box": [35, 80, 70, 96],
            "entry_bounding_box": [101, 80, 279, 109],
            "entry_text": {"text": "Dana", "font_size": 12},
        }],
    }), encoding="utf-8")
    skill(root, "check_bounding_boxes.py", fields)
    skill(root, "fill_pdf_form_with_annotations.py", "paper-form.pdf", fields, "annotated.pdf")
    annotations = PdfReader("annotated.pdf").pages[0]["/Annots"]
    assert annotations[0].get_object()["/Contents"] == "Dana"
    skill(root, "convert_pdf_to_images.py", "annotated.pdf", "form-images")
    with Image.open("form-images/page_1.png") as preview:
        preview.verify()

    expected = {"chi_sim": "简体中文", "chi_tra": "發票號碼", "eng": "PDF SEARCH TEST"}
    pages = PdfWriter()
    pages.append("filled.pdf")
    for language, text in expected.items():
        image = Image.new("RGB", (1200, 450), "white")
        ImageDraw.Draw(image).text((100, 130), text, font=ImageFont.truetype(font, 100), fill="black")
        image.save("scan.pdf", resolution=144)
        skill(root, "ocr_pdf.py", "scan.pdf", "searchable.pdf", "--node", node, "--languages", language)
        recognized = PdfReader("searchable.pdf").pages[0].extract_text()
        assert text.replace(" ", "") in "".join(recognized.split()), (language, recognized)
        with pypdfium2.PdfDocument("scan.pdf") as original, pypdfium2.PdfDocument("searchable.pdf") as searchable:
            assert original[0].render().to_pil().tobytes() == searchable[0].render().to_pil().tobytes(), language
        pages.append("searchable.pdf")
    pages.write("merged.pdf")
    with pikepdf.open("merged.pdf") as merged:
        assert len(merged.pages) == 4
        merged.save("encrypted.pdf", encryption=pikepdf.Encryption(owner="owner", user="reader"))
    with pikepdf.open("encrypted.pdf", password="reader") as encrypted:
        del encrypted.pages[1:]
        encrypted.save("split.pdf", encryption=False, linearize=True)
    with pdfplumber.open("split.pdf") as split:
        assert len(split.pages) == 1 and "Name of reviewer" in split.pages[0].extract_text()


if __name__ == "__main__":
    skills, node, font = [Path(arg).resolve() for arg in sys.argv[1:]]
    with tempfile.TemporaryDirectory(prefix="daswork-document-skills-") as directory:
        previous = Path.cwd()
        os.chdir(directory)
        try:
            docx(skills / "docx", node)
            print("docx passed", flush=True)
            xlsx(skills / "xlsx")
            print("xlsx passed", flush=True)
            pptx(skills / "pptx", node)
            print("pptx passed", flush=True)
            pdf(skills / "pdf", node, font)
            print("pdf passed", flush=True)
        finally:
            os.chdir(previous)
