"""Spreadsheet rendering and recalculation for the bundled Office Skills."""

import argparse
import os
from pathlib import Path
import posixpath
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZipFile


SHEET_NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
REL_ID = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id"


def select_sheet(source, output, sheet_name, cell_range):
    from openpyxl import load_workbook

    with source.open("rb") as input_file:
        book = load_workbook(input_file)
    sheet = book[sheet_name]
    sheet.sheet_state = "visible"
    book.active = sheet
    for other in book.worksheets:
        if other != sheet:
            other.sheet_state = "hidden"
    sheet.print_area = cell_range or sheet.calculate_dimension()
    book.save(output)


def sheet_parts(archive, parse):
    relations = parse(archive.read("xl/_rels/workbook.xml.rels"))
    targets = {link.get("Id"): link.get("Target") for link in relations}
    sheets = parse(archive.read("xl/workbook.xml")).find(f"{SHEET_NS}sheets")
    return {
        sheet.get("name"): posixpath.normpath(posixpath.join("xl", targets[sheet.get(REL_ID)]))
        .lstrip("/")
        for sheet in sheets
    }


def copy_formula_caches(source, calculated, output):
    from lxml import etree

    parser = etree.XMLParser(resolve_entities=False, no_network=True)

    def parse(data):
        return etree.fromstring(data, parser)

    cell_tag, formula_tag, value_tag = (f"{SHEET_NS}{name}" for name in ("c", "f", "v"))
    with ZipFile(source) as original, ZipFile(calculated) as results:
        result_paths = sheet_parts(results, parse)
        shared_strings = []
        if "xl/sharedStrings.xml" in results.namelist():
            strings = parse(results.read("xl/sharedStrings.xml"))
            shared_strings = [
                "".join(string.itertext(f"{SHEET_NS}t")) for string in strings
            ]
        fixed = {}
        for sheet_name, part in sheet_parts(original, parse).items():
            sheet = parse(original.read(part))
            formulas = [cell for cell in sheet.iter(cell_tag) if cell.find(formula_tag) is not None]
            if not formulas:
                continue
            result_sheet = parse(results.read(result_paths[sheet_name]))
            caches = {cell.get("r"): cell for cell in result_sheet.iter(cell_tag)}
            for cell in formulas:
                address = cell.get("r")
                computed = caches.get(address)
                value = computed.find(value_tag) if computed is not None else None
                if value is None or computed.find(formula_tag) is None:
                    raise ValueError(f"Missing calculated formula result at {sheet_name}!{address}")
                kind = computed.get("t", "n")
                content = value.text
                if kind == "s":
                    kind, content = "str", shared_strings[int(content)]
                if kind not in {"n", "str", "b", "e", "d"}:
                    raise ValueError(f"Unsupported calculated value at {sheet_name}!{address}")
                cell.set("t", kind)
                cache = cell.find(value_tag)
                if cache is None:
                    cache = etree.Element(value_tag)
                    cell.insert(cell.index(cell.find(formula_tag)) + 1, cache)
                cache.text = content
            fixed[part] = etree.tostring(sheet, encoding="UTF-8", xml_declaration=True)

        with ZipFile(output, "w") as archive:
            for entry in original.infolist():
                data = fixed[entry.filename] if entry.filename in fixed else original.read(entry)
                archive.writestr(entry, data)


def recalculate(source, output, soffice):
    with TemporaryDirectory(prefix="daswork-recalculate-", dir=output.parent) as directory:
        root = Path(directory)
        command = [str(soffice)]
        if sys.platform == "darwin":
            command.append("-env:DASWORK_HEADLESS_NO_IPC=1")
        command.extend([
            f"-env:UserInstallation={(root / 'profile').as_uri()}",
            "--headless", "--nologo", "--norestore", "--convert-to", "xlsx",
            "--outdir", str(root), str(source),
        ])
        subprocess.run(command, check=True, timeout=120)
        calculated = root / source.name
        if not calculated.is_file():
            raise ValueError("LibreOffice did not produce a recalculated workbook")
        merged = root / "with-formula-caches.xlsx"
        copy_formula_caches(source, calculated, merged)
        os.replace(merged, output)


def main():
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True, dest="operation")
    select = commands.add_parser("select-sheet", help="Prepare a print copy for visual inspection")
    select.add_argument("--sheet", required=True)
    select.add_argument("--range")
    recalc = commands.add_parser("recalculate", help="Refresh formula caches in a separate workbook")
    recalc.add_argument("--soffice", required=True, type=Path)
    for command in (select, recalc):
        command.add_argument("input", type=Path)
        command.add_argument("output", type=Path)
    args = parser.parse_args()
    source, output = args.input.resolve(), args.output.resolve()
    if source.suffix.lower() != ".xlsx" or output.suffix.lower() != ".xlsx" or source == output:
        parser.error("provide separate XLSX input and output paths")
    if args.operation == "select-sheet":
        select_sheet(source, output, args.sheet, args.range)
    else:
        recalculate(source, output, args.soffice)


if __name__ == "__main__":
    main()
