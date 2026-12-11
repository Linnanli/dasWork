"""Add offline OCR text to scanned pages while keeping their original content."""

import argparse
import math
import subprocess
import tempfile
from pathlib import Path

import pypdfium2
from pypdf import PdfReader, PdfWriter, Transformation


def text_placement(page, text_page, bounds):
    left, bottom, right, top = bounds
    rotation = page.rotation % 360
    width, height = right - left, top - bottom
    matrix = {
        0: (1, 0, 0, 1, left, bottom),
        90: (0, 1, -1, 0, right, bottom),
        180: (-1, 0, 0, -1, right, top),
        270: (0, -1, 1, 0, left, top),
    }[rotation]
    if rotation in (90, 270):
        width, height = height, width
    return Transformation().scale(
        width / float(text_page.mediabox.width), height / float(text_page.mediabox.height)
    ).transform(Transformation(matrix))


def add_text_layer(source, destination, node, languages):
    if source.resolve() == destination.resolve():
        raise ValueError("Use a different path for the searchable PDF.")
    reader = PdfReader(source)
    writer = PdfWriter(clone_from=reader)
    with tempfile.TemporaryDirectory(prefix="daswork-ocr-") as directory:
        scratch = Path(directory)
        images = []
        with pypdfium2.PdfDocument(source) as document:
            for index, page in enumerate(reader.pages):
                if page.extract_text().strip():
                    continue
                pdfium_page = document[index]
                try:
                    bounds = pdfium_page.get_bbox()
                    width, height = pdfium_page.get_size()
                    # Target 300 DPI and keep large-format scans within 25 megapixels.
                    scale = min(300 / 72, math.sqrt(25_000_000 / (width * height)))
                    bitmap = pdfium_page.render(scale=scale, draw_annots=False, rev_byteorder=True)
                    image = scratch / f"page-{index + 1}.png"
                    try:
                        bitmap.to_pil().save(image, dpi=(round(scale * 72),) * 2)
                    finally:
                        bitmap.close()
                    images.append((index, image, bounds))
                finally:
                    pdfium_page.close()

        if images:
            # Pass a directory instead of one argument per page on Windows.
            subprocess.run(
                [node, Path(__file__).with_name("ocr_pages.cjs"), "+".join(languages), scratch],
                check=True,
            )
        for index, image, bounds in images:
            text_page = PdfReader(f"{image}.pdf").pages[0]
            page = writer.pages[index]
            page.merge_transformed_page(text_page, text_placement(page, text_page, bounds))
        writer.write(destination)
    return len(images)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--node", required=True, type=Path, help="Absolute path to Runtime Node")
    supported_languages = ["chi_sim", "chi_tra", "eng"]
    parser.add_argument("--languages", nargs="+", choices=supported_languages, default=supported_languages)
    args = parser.parse_args()
    pages = add_text_layer(args.input, args.output, args.node, args.languages)
    print(f"OCR processed {pages} scanned page(s): {args.output}")
