"""Turns outlines on a photo into areas, quantities and costs.

The four facade corners and the facade's real size give a perspective transform from the photo to
a flat wall measured in feet. Everything is taken to lie on that one plane, so depth (balcony
floors, pillar sides, set-back walls) is not seen; the user can type those sizes instead.
"""

import math

import cv2
import numpy as np

from app.schemas.estimate import (
    CategoryTotal,
    CostLine,
    Estimate,
    RateOverride,
    SurfaceMeasure,
)
from app.schemas.image import Component, Measurement
from app.schemas.material import Material
from app.services.overlay import FOREGROUND, polygon_mask

# Longest side of the grid areas are counted on. Enough for under 1% error and light on memory.
GRID = 1000
# Paint goes on the frame or bars only, not on the glass or the gaps.
PAINTED_SHARE = {"window": 0.3, "railing": 0.5}


class EstimateError(Exception):
    """The message is shown to the user."""


def homography(measurement: Measurement) -> np.ndarray:
    """Maps photo fractions to feet on the facade."""
    corners = np.array(measurement.corners, np.float64)
    edges = np.roll(corners, -1, axis=0) - corners
    following = np.roll(edges, -1, axis=0)
    turns = edges[:, 0] * following[:, 1] - edges[:, 1] * following[:, 0]
    # y points down, so corners given clockwise on screen always turn the positive way.
    if not (turns > 1e-4).all():
        raise EstimateError("Place the corners in order: top left, top right, bottom right, bottom left")
    w, h = measurement.width_ft, measurement.height_ft
    target = np.array([[0, 0], [w, 0], [w, h], [0, h]], np.float32)
    return cv2.getPerspectiveTransform(corners.astype(np.float32), target)


def surface_sizes(
    components: list[Component], measurement: Measurement, width: int, height: int
) -> dict[str, tuple[float, float]]:
    """Visible area in sq ft and overall length in ft of each surface."""
    matrix = homography(measurement)
    scale = min(1.0, GRID / max(width, height))
    columns, rows = max(1, round(width * scale)), max(1, round(height * scale))

    # How many square feet each pixel of the grid stands for.
    x = (np.arange(columns, dtype=np.float32) + 0.5) / columns
    y = (np.arange(rows, dtype=np.float32) + 0.5) / rows
    depth = matrix[2, 0] * x[None, :] + matrix[2, 1] * y[:, None] + matrix[2, 2]
    visible_plane = depth > 1e-6
    pixel = abs(float(np.linalg.det(matrix))) / (columns * rows)
    feet = np.where(visible_plane, pixel / np.where(visible_plane, depth, 1) ** 3, 0)

    masks = [polygon_mask(component, columns, rows) for component in components]
    order = [(float(mask.sum()), index) for index, mask in enumerate(masks)]
    sizes = {}
    for index, component in enumerate(components):
        points = np.array(component.polygon, np.float64)
        projected = np.c_[points, np.ones(len(points))] @ matrix.T
        if (projected[:, 2] <= 1e-6).any():
            raise EstimateError("The corners do not fit this photo. Adjust them to follow the facade")
        across = projected[:, 0] / projected[:, 2]

        # Take away whatever is in front, so that no area is counted twice.
        mask = masks[index].copy()
        for other, item in enumerate(components):
            if other == index:
                continue
            in_front = item.type in FOREGROUND and component.type not in FOREGROUND
            if in_front or order[other] < order[index]:
                mask *= 1 - masks[other]
        sizes[component.id] = (float((mask * feet).sum()), float(across.max() - across.min()))
    return sizes


def estimate(
    components: list[Component],
    selections: dict[str, dict[str, str]],
    materials: dict[str, Material],
    measurement: Measurement,
    rates: dict[str, RateOverride],
    width: int,
    height: int,
) -> Estimate:
    sizes = surface_sizes(components, measurement, width, height)
    surfaces = []
    keys = []  # the cost line each surface belongs to
    net: dict[tuple[str, str], float] = {}
    for component in components:
        selection = selections.get(component.id)
        material = materials.get(selection["material_id"]) if selection else None
        if material is None:
            continue
        area, length = sizes[component.id]
        override = measurement.overrides.get(component.id)
        if material.measure == "length":
            computed, typed = length, override.length_ft if override else None
        else:
            share = PAINTED_SHARE.get(component.type, 1) if material.category == "paint" else 1
            computed, typed = area * share, override.area_sqft if override else None
        value = typed if typed is not None else computed
        surfaces.append(
            SurfaceMeasure(
                component_id=component.id, label=component.label, type=component.type,
                material_id=material.id, measure=material.measure,
                computed=round(computed, 2), value=round(value, 2), overridden=typed is not None,
            )
        )
        key = (material.id, selection["option_id"])
        keys.append(key)
        net[key] = net.get(key, 0) + value

    lines = []
    # One line per material and color, since each color is bought separately.
    for (material_id, option_id), measured in net.items():
        material = materials[material_id]
        option = next((item for item in material.options if item.id == option_id), None)
        if option is None:
            raise EstimateError("This design uses a color that is no longer in the catalog. Save it again")
        custom = rates.get(material_id, RateOverride())
        wastage = material.wastage_percent if custom.wastage_percent is None else custom.wastage_percent
        material_rate = material.material_rate if custom.material_rate is None else custom.material_rate
        labor_rate = material.labor_rate if custom.labor_rate is None else custom.labor_rate
        measured = round(measured, 2)
        # Rounded first so that float noise does not buy an extra unit.
        quantity = math.ceil(round(measured * material.coats / material.coverage * (1 + wastage / 100), 6))
        material_cost = round(quantity * material_rate, 2)
        labor_cost = round(measured * labor_rate, 2)
        lines.append(
            CostLine(
                material_id=material_id, option_id=option_id, material=material.name, option=option.name,
                category=material.category, unit=material.unit, measure=material.measure, net=measured,
                wastage_percent=wastage, quantity=quantity, material_rate=material_rate, labor_rate=labor_rate,
                material_cost=material_cost, labor_cost=labor_cost, total=round(material_cost + labor_cost, 2),
            )
        )

    # Units are rounded up per line, so a surface gets its share of the line by size.
    by_key = {(line.material_id, line.option_id): line for line in lines}
    for surface, key in zip(surfaces, keys):
        surface.cost = round(by_key[key].total * surface.value / net[key], 2) if net[key] else 0

    categories = []
    for category in dict.fromkeys(line.category for line in lines):
        group = [line for line in lines if line.category == category]
        categories.append(
            CategoryTotal(
                category=category,
                material_cost=round(sum(line.material_cost for line in group), 2),
                labor_cost=round(sum(line.labor_cost for line in group), 2),
                total=round(sum(line.total for line in group), 2),
            )
        )
    return Estimate(
        surfaces=surfaces,
        lines=lines,
        categories=categories,
        material_total=round(sum(line.material_cost for line in lines), 2),
        labor_total=round(sum(line.labor_cost for line in lines), 2),
        total=round(sum(line.total for line in lines), 2),
    )
