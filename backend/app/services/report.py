"""The PDF a homeowner takes to a contractor."""

from datetime import date
from io import BytesIO
from pathlib import Path

from fpdf import FPDF
from fpdf.enums import XPos, YPos
from fpdf.fonts import FontFace

from app.models.design import Design
from app.models.project import Project
from app.schemas.estimate import Estimate
from app.schemas.material import Material

# Shipped with the app, for the rupee sign. Without it the built-in font only has Latin letters.
FONT_DIR = Path(__file__).resolve().parent.parent / "fonts"
ACCENT = (154, 91, 47)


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
        if self.get_y() > self.h - 50:  # keep a heading with what follows it
            self.add_page()
        self.ln(4)
        self.set_text_color(*ACCENT)
        self.line_of(text, 13, "B", 7)
        self.set_text_color(0)

    def grid(self, headings: list[str], rows: list[list[str]], widths: list[int], align: list[str],
             bold_from: int | None = None) -> None:
        self.set_font(self.family_name, "", 8.5)
        with self.table(col_widths=widths, text_align=align, line_height=4.6,
                        headings_style=FontFace(emphasis="BOLD", fill_color=(243, 228, 214))) as table:
            table.row([self.clean(item) for item in headings])
            for index, row in enumerate(rows):
                style = FontFace(emphasis="BOLD") if bold_from is not None and index >= bold_from else None
                table.row([self.clean(item) for item in row], style=style)


def picture(report: Report, source, caption: str) -> None:
    """Fits the picture in half a page, keeping its shape, so that both photos share one page."""
    if report.get_y() > report.h - 120:
        report.add_page()
    report.image(source, w=report.epw, h=95, keep_aspect_ratio=True)
    report.line_of(caption, 9)
    report.ln(2)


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
    pdf.line_of(project.name, 12, "B", 6)
    if project.address:
        pdf.line_of(project.address)
    pdf.line_of(f"Design: {design.name}    Date: {date.today():%d %b %Y}")
    pdf.line_of(f"Estimated total: {pdf.money(result.total)}", 14, "B", 9)
    pdf.ln(2)
    picture(pdf, BytesIO(photo), "Original")
    picture(pdf, BytesIO(redesigned), "Redesigned (a flat preview of the chosen materials, not a photograph)")

    pdf.add_page()
    pdf.heading("Surfaces and materials")
    options = {(line.material_id, line.option_id): line.option for line in result.lines}
    rows = []
    for surface in result.surfaces:
        material = materials[surface.material_id]
        option = options[(material.id, design.selections[surface.component_id]["option_id"])]
        unit = "running ft" if surface.measure == "length" else "sq ft"
        rows.append([
            surface.label,
            f"{material.name}, {option.lower()}",
            f"{number(surface.value)} {unit}{' *' if surface.overridden else ''}",
            pdf.money(surface.cost),
        ])
    pdf.grid(["Surface", "Material and color", "Size", "Cost share"], rows, [32, 38, 17, 13],
             ["LEFT", "LEFT", "RIGHT", "RIGHT"])
    if any(surface.overridden for surface in result.surfaces):
        pdf.line_of("* Size changed by the owner's edits. Other sizes are worked out from the photo.", 8)

    pdf.heading("Quantities and cost")
    pdf.grid(
        ["Material", "Net size", "Wastage", "To buy", "Rate", "Material", "Labor", "Total"],
        [[
            f"{line.material}, {line.option.lower()}",
            f"{number(line.net)} {'running ft' if line.measure == 'length' else 'sq ft'}",
            f"{number(line.wastage_percent)}%",
            f"{line.quantity} {line.unit.removesuffix('s') if line.quantity == 1 else line.unit}",
            f"{pdf.money(line.material_rate)} material\n{pdf.money(line.labor_rate)} labor",
            pdf.money(line.material_cost),
            pdf.money(line.labor_cost),
            pdf.money(line.total),
        ] for line in result.lines],
        [21, 12, 9, 13, 17, 10, 10, 11],
        ["LEFT", "RIGHT", "RIGHT", "RIGHT", "RIGHT", "RIGHT", "RIGHT", "RIGHT"],
    )

    pdf.heading("Totals by category")
    totals = [[
        item.category.replace("_", " ").capitalize(),
        pdf.money(item.material_cost),
        pdf.money(item.labor_cost),
        pdf.money(item.total),
    ] for item in result.categories]
    totals.append(["Grand total", pdf.money(result.material_total), pdf.money(result.labor_total),
                   pdf.money(result.total)])
    pdf.grid(["Category", "Material", "Labor", "Total"], totals, [40, 20, 20, 20],
             ["LEFT", "RIGHT", "RIGHT", "RIGHT"], bold_from=len(totals) - 1)

    pdf.heading("About the materials")
    for material_id in dict.fromkeys(line.material_id for line in result.lines):
        material = materials[material_id]
        pdf.line_of(material.name, 9.5, "B", 5)
        pdf.line_of(f"{material.description} Typical life: {material.durability}. {material.maintenance}", 9, "", 4.6)
        pdf.ln(1)

    pdf.heading("Assumptions and limits")
    for text in [
        "Sizes come from one photo, treating the front as a single flat wall. Verify them on site.",
        "Net areas leave out openings and anything in front of a surface. Painted windows count 30% and "
        "painted railings 50% of their outline. Railing materials are measured by length.",
        "Rates, coverage and wastage are starting assumptions or the owner's own figures, not supplier quotes.",
        "GST, transport and scaffolding are not included.",
    ]:
        pdf.line_of(f"- {text}", 9, "", 4.8)
    return bytes(pdf.output())
