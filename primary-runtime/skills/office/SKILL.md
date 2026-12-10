---
name: office
description: Route Word, Excel, PowerPoint, and PDF tasks to the format skills and bundled rendering, conversion, or recalculation tools.
---

# Office task routing

Use `office-docx`, `office-xlsx`, or `office-pptx` to create, read, or edit the corresponding format. For conversion or rendering alone, use this guide.

## Runtime tools

Call `load_workspace_dependencies` to get the verified Python, package directory, LibreOffice (`soffice`), `pdfinfo`, and `pdftoppm` paths. Use the returned paths and keep scripts and temporary files in the task workspace. Use the same loaded dependencies for the entire task.

Run Office Python scripts with the returned interpreter and add the returned package directory to `sys.path` before importing libraries.

## Convert and render

Use the headless `soffice` command and font configuration from the tool result with a unique writable profile. Set `--convert-to` to the requested format and pass a separate output directory. For PDF delivery, verify the result starts with `%PDF-` and deliver that file.

For visual inspection of Office files, first convert to PDF. For an existing PDF, use it directly. Run `pdfinfo` for its page count and `pdftoppm -f <first-page> -l <last-page> -r 144 -png <pdf> <output-prefix>` for the pages needed. Review the images before delivery when the format guide or user requests a visual check.

Treat blank or transparent renders of populated pages as a rendering failure. If visual verification is incomplete at delivery, identify the pages or ranges that still need review.

For a worksheet or a cell range, run `select-sheet` with the returned Office workflow script. Set the sheet name and optionally an A1 range such as `A1:H40`. Convert the resulting temporary workbook to PDF and render its pages.

```text
<Runtime Python> -I -B <Office workflow> select-sheet --sheet <sheet> [--range <A1-range>] <input.xlsx> <print-copy.xlsx>
```

## Recalculate Excel formulas

When fresh formula results are needed, run this workflow before the final checks in `office-xlsx`. LibreOffice calculates a copy, and the workflow transfers the results into the delivery copy of the original workbook.

```text
<Runtime Python> -I -B <Office workflow> recalculate --soffice <soffice> <input.xlsx> <final.xlsx>
```

Keep the source and intermediate files separate. Link the final file from the reply using its actual workspace path.
