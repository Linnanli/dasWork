package org.dromara.web.enterprise;

import org.apache.fesod.sheet.context.AnalysisContext;
import org.apache.fesod.sheet.enums.CellDataTypeEnum;
import org.apache.fesod.sheet.event.AnalysisEventListener;
import org.apache.fesod.sheet.metadata.data.ReadCellData;
import org.dromara.common.excel.core.DefaultExcelResult;
import org.dromara.common.excel.core.ExcelListener;
import org.dromara.common.excel.core.ExcelResult;

import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Template Excel listener with enterprise column, formula and text-identity rules. */
final class EnterpriseImportListener extends AnalysisEventListener<Map<Integer, String>> implements ExcelListener<Map<Integer, String>> {
    private final DefaultExcelResult<Map<Integer, String>> excelResult = new DefaultExcelResult<>();
    private final String sheetName;
    private final List<String> fields;
    private final List<String> required;
    private final int maxRows;
    private final Map<Integer, String> columns = new LinkedHashMap<>();
    private final List<Map<String, Object>> rows = new ArrayList<>();

    EnterpriseImportListener(String kind, List<String> fields, int maxRows) {
        this.sheetName = "DEPARTMENTS".equals(kind) ? "departments" : "people";
        this.fields = fields; this.maxRows = maxRows;
        this.required = "PEOPLE".equals(kind) ? fields.subList(0, 5) : fields;
    }

    @Override
    public void invokeHead(Map<Integer, ReadCellData<?>> head, AnalysisContext context) {
        if (context.readSheetHolder().getSheetNo() != 0 || !sheetName.equals(context.readSheetHolder().getSheetName())) {
            throw failure("IMPORT_SHEET", "仅允许一个名为 " + sheetName + " 的工作表");
        }
        if (context.readRowHolder().getRowIndex() != 0 || head.size() < required.size() || head.size() > fields.size()) {
            throw failure("IMPORT_COLUMNS", "表头必须使用固定模板字段，不能增加其他列");
        }
        Set<String> names = new HashSet<>();
        for (var column : head.entrySet()) {
            ReadCellData<?> cell = column.getValue();
            String name = cell.getStringValue();
            if (cell.getType() != CellDataTypeEnum.STRING || !fields.contains(name) || !names.add(name)) {
                throw failure("IMPORT_COLUMNS", "表头包含未知或重复字段");
            }
            columns.put(column.getKey(), name);
        }
        if (!names.containsAll(required)) throw failure("IMPORT_COLUMNS", "缺少模板必备字段");
    }

    @Override
    public void invoke(Map<Integer, String> ignored, AnalysisContext context) {
        int index = context.readRowHolder().getRowIndex();
        if (index > maxRows) throw new EnterpriseException("IMPORT_ROW_LIMIT", "文件超过公布的导入行数上限", 413);
        Map<Integer, org.apache.fesod.sheet.metadata.Cell> cells = context.readRowHolder().getCellMap();
        List<Map<String, Object>> errors = new ArrayList<>();
        Map<String, String> values = new LinkedHashMap<>();
        for (var cell : cells.entrySet()) {
            if (!columns.containsKey(cell.getKey()) && cell.getValue() instanceof ReadCellData<?> data && data.getType() != CellDataTypeEnum.EMPTY) {
                errors.add(error("IMPORT_COLUMNS", "数据包含模板以外的列"));
            }
        }
        for (var column : columns.entrySet()) {
            String value = "";
            if (cells.get(column.getKey()) instanceof ReadCellData<?> cell) {
                if (cell.getFormulaData() != null) errors.add(error("FORMULA_NOT_ALLOWED", "不接受公式，请使用文本值"));
                else if (cell.getType() != CellDataTypeEnum.STRING && cell.getType() != CellDataTypeEnum.EMPTY) {
                    errors.add(error("TEXT_CELL_REQUIRED", column.getValue() + " 必须为文本单元格，以免丢失编号前导零"));
                } else if (cell.getType() == CellDataTypeEnum.STRING) value = cell.getStringValue();
            }
            values.put(column.getValue(), value);
        }
        rows.add(Map.of("rowNumber", index + 1, "values", values, "errors", errors));
        if (errors.isEmpty()) excelResult.getList().add(ignored);
        else for (var error : errors) excelResult.getErrorList().add("第" + (index + 1) + "行：" + error.get("message"));
    }

    @Override
    public void doAfterAllAnalysed(AnalysisContext context) {
        if (columns.isEmpty()) throw failure("IMPORT_COLUMNS", "模板缺少表头");
    }

    @Override
    public ExcelResult<Map<Integer, String>> getExcelResult() { return excelResult; }

    List<Map<String, Object>> rows() { return rows; }

    private static Map<String, Object> error(String code, String message) { return Map.of("code", code, "message", message); }
    private static EnterpriseException failure(String code, String message) { return new EnterpriseException(code, message, 400); }
}
