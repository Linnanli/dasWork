"""Accept all tracked changes in a DOCX file.

DasWork applies revisions to Word XML to preserve the package and avoid the
LibreOffice macro hanging in its headless Runtime.
"""

import argparse
import os
import tempfile
from pathlib import Path
from zipfile import BadZipFile, ZipFile

from lxml import etree


WORD_NAMESPACES = {
    "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
    "http://purl.oclc.org/ooxml/wordprocessingml/main",
}
KEEP_CONTENT = {"ins", "moveTo"}
REMOVE = {
    "del", "delText", "delInstrText", "moveFrom", "cellIns", "cellDel", "cellMerge",
    "rPrChange", "pPrChange", "sectPrChange", "tblPrChange", "tblPrExChange",
    "tblGridChange", "trPrChange", "tcPrChange", "numberingChange",
    "moveFromRangeStart", "moveFromRangeEnd", "moveToRangeStart", "moveToRangeEnd",
    "customXmlInsRangeStart", "customXmlInsRangeEnd", "customXmlDelRangeStart", "customXmlDelRangeEnd",
    "customXmlMoveFromRangeStart", "customXmlMoveFromRangeEnd", "customXmlMoveToRangeStart",
    "customXmlMoveToRangeEnd",
}


def _accept_xml(data, parser):
    root = etree.fromstring(data, parser)
    ns = etree.QName(root).namespace
    if ns not in WORD_NAMESPACES:
        return data
    w = f"{{{ns}}}"
    revisions = list(root.iter(*(w + tag for tag in KEEP_CONTENT | REMOVE)))
    if not revisions:
        return data

    for row in list(root.iter(w + "tr")):
        if row.find(f"{w}trPr/{w}del") is not None:
            row.getparent().remove(row)
    for cell in list(root.iter(w + "tc")):
        if cell.find(f"{w}tcPr/{w}cellDel") is not None:
            cell.getparent().remove(cell)
            continue
        merge = cell.find(f"{w}tcPr/{w}cellMerge")
        if merge is not None and merge.get(w + "vMerge") in {"cont", "rest"}:
            value = {"cont": "continue", "rest": "restart"}[merge.get(w + "vMerge")]
            settings = merge.getparent()
            vertical_merge = settings.find(w + "vMerge")
            if vertical_merge is None:
                vertical_merge = etree.Element(w + "vMerge")
                predecessors = {w + tag for tag in ("cnfStyle", "tcW", "gridSpan", "hMerge")}
                index = next(i for i, child in enumerate(settings) if child.tag not in predecessors)
                settings.insert(index, vertical_merge)
            vertical_merge.set(w + "val", value)

    # The following paragraph owns the properties of a joined paragraph.
    for paragraph in list(root.iter(w + "p")):
        properties = paragraph.find(f"{w}pPr/{w}rPr")
        following = paragraph.getnext()
        if properties is None or following is None or following.tag != w + "p":
            continue
        if all(properties.find(w + tag) is None for tag in ("del", "moveFrom")):
            continue
        index = int(following.find(w + "pPr") is not None)
        for child in list(paragraph):
            if child.tag != w + "pPr":
                following.insert(index, child)
                index += 1
        paragraph.getparent().remove(paragraph)

    for revision in revisions:
        parent = revision.getparent()
        if parent is None:
            continue
        if etree.QName(revision).localname in KEEP_CONTENT:
            index = parent.index(revision)
            for child in list(revision):
                parent.insert(index, child)
                index += 1
        parent.remove(revision)
    return etree.tostring(root, encoding="UTF-8", xml_declaration=True)


def accept_changes(input_file: str, output_file: str) -> tuple[None, str]:
    source = Path(input_file)
    destination = Path(output_file)
    if not source.exists():
        return None, f"Error: Input file not found: {input_file}"
    if source.suffix.lower() != ".docx":
        return None, f"Error: Input file is not a DOCX file: {input_file}"
    if source.resolve() == destination.resolve():
        return None, "Error: Use a different output file for the accepted copy."

    parser = etree.XMLParser(resolve_entities=False, no_network=True)
    try:
        destination.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="docx-accept-", dir=destination.parent) as directory:
            draft = Path(directory) / "accepted.docx"
            with ZipFile(source) as document, ZipFile(draft, "w") as accepted:
                for entry in document.infolist():
                    contents = document.read(entry)
                    if entry.filename.startswith("word/") and entry.filename.endswith(".xml"):
                        contents = _accept_xml(contents, parser)
                    accepted.writestr(entry, contents)
            os.replace(draft, destination)
    except (OSError, BadZipFile, etree.XMLSyntaxError) as error:
        return None, f"Error: Failed to accept tracked changes: {error}"

    return None, f"Successfully accepted all tracked changes: {input_file} -> {output_file}"


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Accept all tracked changes in a DOCX file"
    )
    parser.add_argument("input_file", help="Input DOCX file with tracked changes")
    parser.add_argument(
        "output_file", help="Output DOCX file (clean, no tracked changes)"
    )
    args = parser.parse_args()

    _, message = accept_changes(args.input_file, args.output_file)
    print(message)

    if message.startswith("Error:"):
        raise SystemExit(1)
