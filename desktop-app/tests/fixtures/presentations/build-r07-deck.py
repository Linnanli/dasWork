"""Create the deterministic Office deck used by the signed Runtime chat test."""

from pathlib import Path
import sys

packages, output, image, *facts = sys.argv[1:]
sys.path.insert(0, packages)

from pptx import Presentation
from pptx.chart.data import CategoryChartData
from pptx.dml.color import RGBColor
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION
from pptx.oxml.xmlchemy import OxmlElement
from pptx.util import Inches, Pt


font = "Noto Sans CJK SC"
deck = Presentation()
deck.slide_width = Inches(13.333)
deck.slide_height = Inches(7.5)


def text(shape, content, size):
    for index, line in enumerate(content.splitlines()):
        paragraph = shape.text_frame.add_paragraph() if index else shape.text_frame.paragraphs[0]
        run = paragraph.add_run()
        run.text = line
        run.font.name = font
        run.font.size = Pt(size)
        run.font.color.rgb = RGBColor.from_string("22334D")
        east_asia = OxmlElement("a:ea")
        east_asia.set("typeface", font)
        run._r.get_or_add_rPr().append(east_asia)


def textbox(slide, content, *, x=0.8, y=1.4, width=11.7, height=0.7, size=22):
    shape = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(width), Inches(height))
    text(shape, content, size)


def add_slide(title):
    slide = deck.slides.add_slide(deck.slide_layouts[6])
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = RGBColor.from_string("EAF2FF")
    textbox(slide, title, y=0.42, height=0.82, size=36)
    return slide


cover = add_slide("封面｜AI Agent 安全市场")
textbox(cover, "从市场机会到可审计的工具调用治理", y=2.4, size=28)
textbox(cover, "市场观察 · 2026", y=4.5)

agenda = add_slide("议程｜市场机会与风险")
agenda_items = ["01 市场规模", "02 企业试点", "03 需求结构", "04 治理行动"]
for index, item in enumerate(agenda_items):
    textbox(agenda, item, y=1.6 + index * 1.05, size=24)

summary = add_slide("摘要｜核心结论")
for index, fact in enumerate(facts):
    textbox(summary, fact, y=1.45 + index * 0.9)

detail = add_slide("数据表｜细分需求对比")
rows = [("需求细分", "比例"), ("身份与权限治理", "46%"), ("工具与执行审计", "32%"), ("其他", "22%")]
table = detail.shapes.add_table(len(rows), 2, Inches(0.8), Inches(1.6), Inches(11.7), Inches(4)).table
for index, row in enumerate(rows):
    for column, value in enumerate(row):
        cell = table.cell(index, column)
        text(cell, value, 21)
        cell.fill.solid()
        cell.fill.fore_color.rgb = RGBColor.from_string("B7D2FF" if index == 0 else "F6FAFF")

chart_slide = add_slide("数据图｜市场规模与渗透率")
data = CategoryChartData()
data.categories = ["市场规模（亿元）", "企业试点渗透率（%）"]
data.add_series("市场指标", (18.4, 37))
chart = chart_slide.shapes.add_chart(
    XL_CHART_TYPE.COLUMN_CLUSTERED, Inches(1.0), Inches(1.5), Inches(11.3), Inches(4.9), data
).chart
chart.has_legend = True
chart.legend.position = XL_LEGEND_POSITION.BOTTOM
chart.legend.font.name = font
chart.legend.font.size = Pt(16)
chart.category_axis.tick_labels.font.name = font
chart.category_axis.tick_labels.font.size = Pt(16)

picture = add_slide("图片｜安全控制图示")
graphic = picture.shapes.add_picture(image, Inches(1.0), Inches(1.65), width=Inches(11.3))
graphic._element.nvPicPr.cNvPr.set("descr", "AI Agent 安全控制图示")

deck.save(output)
reopened = Presentation(Path(output))
assert len(reopened.slides) == 6
print("office:created:6")
