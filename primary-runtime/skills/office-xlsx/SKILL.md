---
name: office-xlsx
description: Read, create, edit, and validate Excel workbooks, data, and formulas (.xlsx).
---

# Excel workbooks

Use `openpyxl` and `pandas` unless an explicit user or applicable AGENTS.md requirement names another library. Call `load_workspace_dependencies` and use the listed Runtime Python and package directory. The `office` skill describes the Python environment and Office operations.

Keep scripts, working files, and outputs in the task workspace. The runtime and skill directory are shared read-only resources. Save to a new workbook unless the user requests an in-place edit.

Name Python scripts for their task, such as `edit_xlsx.py`; avoid module names such as `inspect.py`, `openpyxl.py`, or `pandas.py` that shadow imported libraries.

## Read and modify

openpyxl cannot read legacy `.xls` files. Use the conversion command in `office` with `--convert-to xlsx`, then edit the copy.

Use `openpyxl` for existing XLSX workbooks and targeted cell or style changes. Load with `data_only=False` when formulas must survive. Inspect sheet names, the affected cell types, formulas, styles, merged ranges, and referenced ranges before editing. Check the saved file by reopening it, including unchanged content that the request requires preserving.

Use pandas for data analysis and transformations. A DataFrame is not the workbook: exporting it over an existing file can lose sheets, formulas, charts, and formatting. Write analysis results back to the intended ranges with openpyxl. `XlsxWriter` can create new workbooks, but cannot read or modify existing ones.

For a new workbook, the selected Python environment can write editable values, styles, and formulas directly:

```python
from openpyxl import Workbook
from openpyxl.styles import Font

workbook = Workbook()
sheet = workbook.active
sheet.title = "Revenue"
for row in [("Quarter", "Revenue"), ("Q1", 12), ("Q2", 18), ("Total", "=SUM(B2:B3)")]:
    sheet.append(row)
for cell in sheet[1]:
    cell.font = Font(bold=True)
sheet.column_dimensions["A"].width = 18
sheet.column_dimensions["B"].width = 18
workbook.save("report.xlsx")
```

Preserve numbers, dates, booleans, and identifiers as the intended cell types; formatting is not a type conversion. For modifications, load the existing file with `openpyxl.load_workbook("input.xlsx", data_only=False)`, change the requested ranges, and save a separate result. Avoid a DataFrame round trip when workbook features must survive.

openpyxl and XlsxWriter write formulas. `data_only=True` reads the workbook's saved results, which may be absent or stale. When fresh calculated results are needed, run `recalculate` from `office` before the final check. It updates formula caches in a separate copy while preserving formulas, formatting, and other package parts. If recalculation fails, keep the workbook with its formulas and report that the saved values still need recalculation.

Do not rename `.xls`, `.xlsb`, encrypted files, or macro-enabled files to `.xlsx`. They need an appropriate supported operation. `keep_vba=True` can preserve VBA package content in an XLSM workflow, but does not execute or edit macros. Preserve the original and verify each workbook feature the task depends on.

## Check and deliver

Reopen the final workbook with `data_only=False` and verify the requested sheet names, values, types, formulas, styles, and totals against the source data, including content the task needs preserved. After recalculation, also read the affected cells with `data_only=True` and compare the cached results with the expected values.

Use `office` to render when the user asks for images or visual inspection, or when the task targets appearance, such as cell fill colors, text alignment, spacing, or sizing; a request to skip rendering takes precedence. Do not render new workbooks or data or formula edits merely to verify accompanying bold headers or number formats; check these with openpyxl alone.

Render by worksheet name and affected range using the command in `office`. Reuse the rendered image while its workbook and range are unchanged.

For PDF output, use the conversion command in `office` and deliver the verified PDF.

Link the final file from the reply using its actual workspace path, and keep the file available for preview. Include intermediate files only when requested.
