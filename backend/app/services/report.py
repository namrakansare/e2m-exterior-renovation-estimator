"""The PDF a homeowner takes to a contractor."""

from datetime import date
from io import BytesIO
from pathlib import Path

from fpdf import FPDF
from fpdf.enums import XPos, YPos
from fpdf.fonts import FontFace

from app.models.design import Design
from app.models.project import Project
from app.schemas.estimate import CostLine, Estimate
from app.schemas.material import Material

# Shipped with the app, for the rupee sign. Without it the built-in font only has Latin letters.
FONT_DIR = Path(__file__).resolve().parent.parent / "fonts"
ACCENT = (154, 91, 47)
TINT = (243, 228, 214)
MUTED = (110, 110, 110)


def grouped(value: float) -> str:
    """Indian digit grouping: 12,34,567."""
    digits = str(round(abs(value)))
    head, tail = digits[:-3], digits[-3:]
    pairs = []
    while head:
        pairs.insert(0, head[-2:])
        head = head[:-2]
    return ("-" if value < 0 else "") + ",".join([*pairs, tail])


def number(value: float) -> str:
    return f"{value:.1f}".rstrip("0").rstrip(".")


def unit_of(measure: str) -> str:
    return "running ft" if measure == "length" else "sq ft"


def units(line: CostLine) -> str:
    """How much to buy: "1 litre", "11 litres"."""
    return f"{line.quantity} {line.unit.removesuffix('s') if line.quantity == 1 else line.unit}"


def category_name(category: str) -> str:
    return category.replace("_", " ").capitalize()


class Report(FPDF):
    def __init__(self) -> None:
        super().__init__(format="A4")
        self.unicode = (FONT_DIR / "DejaVuSans.ttf").is_file()
        if self.unicode:
            self.add_font("report", "", str(FONT_DIR / "DejaVuSans.ttf"))
            self.add_font("report", "B", str(FONT_DIR / "DejaVuSans-Bold.ttf"))
        self.family_name = "report" if self.unicode else "helvetica"
        self.set_auto_page_break(True, margin=18)

    def clean(self, text: str) -> str:
        return text if self.unicode else text.encode("latin-1", "replace").decode("latin-1")

    def money(self, value: float) -> str:
        return f"{'₹' if self.unicode else 'Rs. '}{grouped(value)}"

    def footer(self) -> None:
        self.set_y(-12)
        self.set_font(self.family_name, "", 8)
        self.set_text_color(110)
        self.cell(0, 6, f"Advisory estimate, not a quotation. Page {self.page_no()} of {{nb}}", align="C")
        self.set_text_color(0)

    def line_of(self, text: str, size: float = 10, style: str = "", height: float = 5.5) -> None:
        self.set_font(self.family_name, style, size)
        self.multi_cell(0, height, self.clean(text), new_x=XPos.LMARGIN, new_y=YPos.NEXT)

    def heading(self, text: str) -> None:
        self.keep_together(45)  # keep a heading with what follows it
        self.ln(4)
        self.set_text_color(*ACCENT)
        self.line_of(text, 13, "B", 7)
        self.set_text_color(0)

    def keep_together(self, height: float) -> None:
        """Starts a new page if a block of this height would not fit on this one."""
        if self.will_page_break(height):
            self.add_page()

    def put(self, x: float, y: float, width: float, text: str, size: float = 9, style: str = "",
            align: str = "L", color: tuple[int, int, int] = (0, 0, 0), height: float = 5) -> float:
        """Writes text in a column at a fixed place and returns where it ends."""
        self.set_xy(x, y)
        self.set_font(self.family_name, style, size)
        self.set_text_color(*color)
        self.multi_cell(width, height, self.clean(text), align=align, new_x=XPos.LMARGIN, new_y=YPos.NEXT)
        self.set_text_color(0)
        return self.get_y()

    def grid(self, headings: list[str], rows: list[list[str]], widths: list[int], align: list[str],
             bold_from: int | None = None, padding: float | None = None) -> None:
        self.set_font(self.family_name, "", 8.5)
        with self.table(col_widths=widths, text_align=align, line_height=4.6, padding=padding,
                        headings_style=FontFace(emphasis="BOLD", fill_color=TINT)) as table:
            table.row([self.clean(item) for item in headings])
            for index, row in enumerate(rows):
                style = FontFace(emphasis="BOLD") if bold_from is not None and index >= bold_from else None
                table.row([self.clean(item) for item in row], style=style)


def details(pdf: Report, pairs: list[list[tuple[str, str]]]) -> None:
    """Label and value rows in two columns, so that long values wrap inside their own column."""
    half, label = pdf.epw / 2, 20
    for row in pairs:
        top = bottom = pdf.get_y()
        for column, (name, value) in enumerate(row):
            if value:
                x = pdf.l_margin + column * half
                pdf.put(x, top, label, name, color=MUTED)
                bottom = max(bottom, pdf.put(x + label, top, half - label - 4, value, style="B"))
        pdf.set_y(bottom + 1)


def total_boxes(pdf: Report, result: Estimate) -> None:
    gap, height, top = 4, 18, pdf.get_y()
    width = (pdf.epw - 2 * gap) / 3
    boxes = [("Material", result.material_total), ("Labor", result.labor_total), ("Estimated total", result.total)]
    pdf.set_draw_color(217, 196, 174)
    pdf.set_fill_color(*TINT)
    for index, (name, value) in enumerate(boxes):
        x = pdf.l_margin + index * (width + gap)
        pdf.rect(x, top, width, height, style="DF" if index == 2 else "D")
        pdf.put(x + 2, top + 2.5, width - 4, name, align="R", color=MUTED)
        pdf.put(x + 2, top + 8.5, width - 4, pdf.money(value), 16, "B", "R", height=7)
    pdf.set_draw_color(0)
    pdf.set_y(top + height)


def photos(pdf: Report, pictures: list[tuple[bytes, str]]) -> None:
    """The pictures side by side in equal boxes, each keeping its shape, with its caption under it."""
    gap, height, top = 4, 75, pdf.get_y()
    width = (pdf.epw - gap) / 2
    for index, (source, caption) in enumerate(pictures):
        x = pdf.l_margin + index * (width + gap)
        pdf.image(BytesIO(source), x=x, y=top, w=width, h=height, keep_aspect_ratio=True)
        pdf.put(x, top + height + 1, width, caption, align="C")
    pdf.set_y(top + height + 7)


def cost_bars(pdf: Report, result: Estimate) -> None:
    """One bar for each category, showing its share of the total."""
    name_width, amount_width, share_width, gap = 32, 30, 14, 3
    bar_width = pdf.epw - name_width - amount_width - share_width - 2 * gap
    for item in result.categories:
        pdf.keep_together(7)
        top = pdf.get_y()
        share = item.total / result.total if result.total else 0
        x = pdf.l_margin + name_width + gap
        pdf.set_fill_color(240, 235, 230)
        pdf.rect(x, top, bar_width, 5, style="F")
        if share:
            pdf.set_fill_color(*ACCENT)
            pdf.rect(x, top, bar_width * share, 5, style="F")
        pdf.put(pdf.l_margin, top, name_width, category_name(item.category))
        pdf.put(x + bar_width + gap, top, amount_width, pdf.money(item.total), align="R")
        pdf.put(pdf.w - pdf.r_margin - share_width, top, share_width, f"{share:.0%}", align="R")
        pdf.set_y(top + 7)
    pdf.set_fill_color(255)  # otherwise the tables that follow are filled with the bar color


def about(pdf: Report, material: Material) -> None:
    pdf.keep_together(30)
    pdf.line_of(material.name, 9.5, "B", 5)
    pdf.line_of(material.description, 9, "", 4.6)
    for name, value in [("Typical life", material.durability), ("Upkeep", material.maintenance)]:
        top = pdf.get_y()
        pdf.put(pdf.l_margin, top, 25, name, color=MUTED, height=4.6)
        pdf.set_y(pdf.put(pdf.l_margin + 25, top, pdf.epw - 25, value, height=4.6))
    pdf.ln(2)


def bullet(pdf: Report, text: str) -> None:
    pdf.keep_together(10)
    top = pdf.get_y()
    pdf.put(pdf.l_margin, top, 5, "•" if pdf.unicode else "-", height=4.8)
    pdf.set_y(pdf.put(pdf.l_margin + 5, top, pdf.epw - 5, text, height=4.8))


def contractor_quote(pdf: Report, result: Estimate) -> None:
    """A page for the contractor to write their own amounts on."""
    pdf.add_page()
    pdf.heading("Contractor's quote")
    rows = [[
        str(index),
        f"{line.material}, {line.option.lower()}",
        units(line),
        pdf.money(line.total),
        "",
    ] for index, line in enumerate(result.lines, 1)]
    rows.append(["", "Total", "", pdf.money(result.total), ""])
    pdf.grid(["#", "Item", "Quantity", "Our total", "Your amount"], rows, [6, 42, 15, 17, 20],
             ["LEFT", "LEFT", "RIGHT", "RIGHT", "RIGHT"], bold_from=len(rows) - 1, padding=2.2)

    pdf.keep_together(62)
    pdf.ln(8)
    pdf.line_of("Notes", 9)
    pdf.set_draw_color(150)
    for _ in range(3):
        pdf.ln(9)
        pdf.line(pdf.l_margin, pdf.get_y(), pdf.w - pdf.r_margin, pdf.get_y())
    pdf.ln(18)
    top, x, gap = pdf.get_y(), pdf.l_margin, 6
    for caption, share in [("Contractor name", 0.4), ("Signature", 0.4), ("Date", 0.2)]:
        width = (pdf.epw - 2 * gap) * share
        pdf.line(x, top, x + width, top)
        pdf.put(x, top + 1, width, caption)
        x += width + gap
    pdf.set_draw_color(0)


def build_report(
    project: Project,
    design: Design,
    result: Estimate,
    materials: dict[str, Material],
    photo: bytes,
    redesigned: bytes,
) -> bytes:
    pdf = Report()
    pdf.set_title(pdf.clean(f"{project.name}: {design.name}"))
    pdf.add_page()
    pdf.line_of("Exterior renovation estimate", 18, "B", 10)
    pdf.set_draw_color(*ACCENT)
    pdf.line(pdf.l_margin, pdf.get_y() + 1, pdf.w - pdf.r_margin, pdf.get_y() + 1)
    pdf.set_draw_color(0)
    pdf.ln(5)
    details(pdf, [
        [("Project", project.name), ("Design", design.name)],
        [("Address", project.address or ""), ("Date", f"{date.today():%d %b %Y}")],
    ])
    pdf.ln(4)
    total_boxes(pdf, result)
    pdf.ln(6)
    photos(pdf, [(photo, "Original"), (redesigned, "Redesigned")])
    pdf.put(pdf.l_margin, pdf.get_y(), pdf.epw,
            "The redesigned picture is a flat preview of the chosen materials, not a photograph.",
            8, align="C", color=MUTED)
    pdf.heading("Where the money goes")
    cost_bars(pdf, result)

    pdf.add_page()
    pdf.heading("Totals by category")
    totals = [[
        category_name(item.category),
        pdf.money(item.material_cost),
        pdf.money(item.labor_cost),
        pdf.money(item.total),
    ] for item in result.categories]
    totals.append(["Grand total", pdf.money(result.material_total), pdf.money(result.labor_total),
                   pdf.money(result.total)])
    pdf.grid(["Category", "Material", "Labor", "Total"], totals, [40, 20, 20, 20],
             ["LEFT", "RIGHT", "RIGHT", "RIGHT"], bold_from=len(totals) - 1)

    pdf.heading("Surfaces and materials")
    options = {(line.material_id, line.option_id): line.option for line in result.lines}
    rows = []
    for surface in result.surfaces:
        material = materials[surface.material_id]
        option = options[(material.id, design.selections[surface.component_id]["option_id"])]
        rows.append([
            surface.label,
            f"{material.name}, {option.lower()}",
            f"{number(surface.value)} {unit_of(surface.measure)}{' *' if surface.overridden else ''}",
            pdf.money(surface.cost),
        ])
    pdf.grid(["Surface", "Material and color", "Size", "Cost share"], rows, [24, 43, 17, 16],
             ["LEFT", "LEFT", "RIGHT", "RIGHT"])
    if any(surface.overridden for surface in result.surfaces):
        pdf.line_of("* Size changed by the owner's edits. Other sizes are worked out from the photo.", 8)

    names = [f"{line.material}, {line.option.lower()}" for line in result.lines]
    pdf.heading("Quantities")
    pdf.grid(
        ["Material", "Net size", "Wastage", "To buy"],
        [[name, f"{number(line.net)} {unit_of(line.measure)}", f"{number(line.wastage_percent)}%", units(line)]
         for name, line in zip(names, result.lines)],
        [46, 20, 16, 18],
        ["LEFT", "RIGHT", "RIGHT", "RIGHT"],
    )
    pdf.heading("Costs")
    pdf.grid(
        ["Material", "Material rate", "Labor rate", "Material", "Labor", "Total"],
        [[
            name,
            pdf.money(line.material_rate),
            pdf.money(line.labor_rate),
            pdf.money(line.material_cost),
            pdf.money(line.labor_cost),
            pdf.money(line.total),
        ] for name, line in zip(names, result.lines)],
        [30, 14, 12, 14, 14, 16],
        ["LEFT", "RIGHT", "RIGHT", "RIGHT", "RIGHT", "RIGHT"],
    )

    pdf.heading("About the materials")
    for material_id in dict.fromkeys(line.material_id for line in result.lines):
        about(pdf, materials[material_id])

    pdf.heading("Assumptions and limits")
    for text in [
        "Sizes come from one photo, treating the front as a single flat wall. Verify them on site.",
        "Net areas leave out openings and anything in front of a surface. Painted windows count 30% and "
        "painted railings 50% of their outline. Railing materials are measured by length.",
        "Rates, coverage and wastage are starting assumptions or the owner's own figures, not supplier quotes.",
        "GST, transport and scaffolding are not included.",
    ]:
        bullet(pdf, text)

    contractor_quote(pdf, result)
    return bytes(pdf.output())
