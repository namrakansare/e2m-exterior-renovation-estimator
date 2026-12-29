"""Turns outlines on a photo into areas, quantities and costs.

The four facade corners and the facade's real size give a perspective transform from the photo to
a flat wall measured in feet. Everything is taken to lie on that one plane, so depth (balcony
floors, pillar sides, set-back walls) is not seen; the user can type those sizes instead.
"""

import math
from typing import NamedTuple

import cv2
import numpy as np

from app.schemas.estimate import (
    CategoryTotal,
    CostLine,
    Estimate,
    PartSize,
    RateOverride,
    Size,
    SurfaceMeasure,
)
from app.schemas.image import Component, Facade, Measurement, Override
from app.schemas.material import Material
from app.services.overlay import FOREGROUND, polygon_mask

# Longest side of the grid areas are counted on. Enough for under 1% error and light on memory.
GRID = 1000
# Paint goes on the frame or bars only, not on the glass or the gaps.
PAINTED_SHARE = {"window": 0.3, "railing": 0.5}
# Parts that stick out of the wall, so their two side faces are added.
DEPTH_TYPES = {"balcony", "pillar"}


class EstimateError(Exception):
    """The message is shown to the user."""


def homography(measurement: Facade) -> np.ndarray:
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


class Shape(NamedTuple):
    area: float  # visible sq ft
    width: float  # overall ft across the wall
    height: float  # overall ft up the wall
    gross: float  # sq ft of the outline, parts in front included
    hidden: dict[str, float]  # sq ft taken away, by the part in front


def surface_sizes(
    components: list[Component], measurement: Measurement, width: int, height: int
) -> dict[str, Shape]:
    """The size of each surface as the photo shows it."""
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
        down = projected[:, 1] / projected[:, 2]

        # Take away whatever is in front, so that no area is counted twice.
        mask = masks[index].copy()
        gross = visible = float((mask * feet).sum())
        hidden = {}
        for other, item in enumerate(components):
            if other == index:
                continue
            in_front = item.type in FOREGROUND and component.type not in FOREGROUND
            if in_front or order[other] < order[index]:
                mask *= 1 - masks[other]
                left = float((mask * feet).sum())
                if left < visible:
                    hidden[item.id] = visible - left
                visible = left
        sizes[component.id] = Shape(
            visible, float(across.max() - across.min()), float(down.max() - down.min()), gross, hidden
        )
    return sizes


def part_sizes(
    components: list[Component], measurement: Measurement, width: int, height: int
) -> dict[str, PartSize]:
    """The size of each part, before and after the user's edits."""
    shapes = surface_sizes(components, measurement, width, height)
    edits = {item.id: measurement.overrides.get(item.id, Override()) for item in components}
    across, up, scales = {}, {}, {}
    for component in components:
        shape, edit = shapes[component.id], edits[component.id]
        across[component.id] = edit.width_ft or edit.length_ft or shape.width
        up[component.id] = edit.height_ft or shape.height
        # How much bigger the part is than the photo shows, so that what is behind it can give way.
        if edit.area_sqft and shape.area and component.type not in DEPTH_TYPES:
            scales[component.id] = edit.area_sqft / shape.area
        else:
            scales[component.id] = (
                across[component.id] / shape.width * up[component.id] / shape.height
                if shape.width and shape.height else 1
            )

    parts = {}
    for component in components:
        shape, edit = shapes[component.id], edits[component.id]
        suggested, depth = 0.0, 0.0
        if component.type in DEPTH_TYPES:
            suggested = component.depth_ft or 0.0
            depth = suggested if edit.depth_ft is None else edit.depth_ft
        area = shape.area + shape.gross * (scales[component.id] - 1)
        area -= sum(taken * (scales[other] - 1) for other, taken in shape.hidden.items())
        area = max(area, 0) + 2 * depth * up[component.id]
        parts[component.id] = PartSize(
            component_id=component.id,
            label=component.label,
            type=component.type,
            computed=Size(
                width_ft=round(shape.width, 2), height_ft=round(shape.height, 2), depth_ft=suggested,
                area_sqft=round(shape.area + 2 * suggested * shape.height, 2),
            ),
            current=Size(
                width_ft=round(across[component.id], 2), height_ft=round(up[component.id], 2), depth_ft=depth,
                area_sqft=round(edit.area_sqft or area, 2),
            ),
        )
    return parts


def estimate(
    components: list[Component],
    selections: dict[str, dict[str, str]],
    materials: dict[str, Material],
    measurement: Measurement,
    rates: dict[str, RateOverride],
    width: int,
    height: int,
) -> Estimate:
    parts = part_sizes(components, measurement, width, height)
    surfaces = []
    keys = []  # the cost line each surface belongs to
    net: dict[tuple[str, str], float] = {}
    for component in components:
        selection = selections.get(component.id)
        material = materials.get(selection["material_id"]) if selection else None
        if material is None:
            continue
        part = parts[component.id]
        if material.measure == "length":
            computed, value = part.computed.width_ft, part.current.width_ft
        else:
            share = PAINTED_SHARE.get(component.type, 1) if material.category == "paint" else 1
            computed, value = part.computed.area_sqft * share, part.current.area_sqft * share
        computed, value = round(computed, 2), round(value, 2)
        surfaces.append(
            SurfaceMeasure(
                component_id=component.id, label=component.label, type=component.type,
                material_id=material.id, measure=material.measure,
                computed=computed, value=value, overridden=value != computed,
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
