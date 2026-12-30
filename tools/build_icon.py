"""Zeichnet das Symbol der Integration. Aufruf: python tools/build_icon.py"""

from pathlib import Path

from PIL import Image, ImageDraw

TARGET = (
    Path(__file__).parent.parent
    / "custom_components"
    / "diagnose_ha_teilnehmer"
    / "brand"
)
S = 4
BLUE, WHITE, RED = (2, 119, 189, 255), (255, 255, 255, 255), (229, 57, 53, 255)


def main() -> None:
    """Funkwellen und ein Thermometer."""
    image = Image.new("RGBA", (512 * S, 512 * S), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)

    def box(*values: float) -> tuple[float, ...]:
        return tuple(value * S for value in values)

    draw.rounded_rectangle(box(16, 16, 496, 496), 108 * S, fill=BLUE)
    # Funkwellen, gleich breit und mit runden Enden
    cx, cy, width = 204, 356, 38
    draw.ellipse(box(cx - 30, cy - 30, cx + 30, cy + 30), fill=WHITE)
    for radius in (82, 150, 218):
        ring = Image.new("L", image.size, 0)
        pen = ImageDraw.Draw(ring)
        outer, inner = radius + width / 2, radius - width / 2
        pen.pieslice(
            box(cx - outer, cy - outer, cx + outer, cy + outer), 225, 315, fill=255
        )
        pen.ellipse(box(cx - inner, cy - inner, cx + inner, cy + inner), fill=0)
        for side in (-1, 1):
            x, y = cx + side * radius * 0.7071, cy - radius * 0.7071
            half = width / 2
            pen.ellipse(box(x - half, y - half, x + half, y + half), fill=255)
        image.paste(WHITE, mask=ring)
    # Thermometer mit Rand in der Hintergrundfarbe
    for grow, color in ((56, BLUE), (32, WHITE)):
        draw.rounded_rectangle(
            box(384 - grow, 236 - grow, 384 + grow, 400), grow * S, fill=color
        )
        bulb = grow + 22
        draw.ellipse(box(384 - bulb, 396 - bulb, 384 + bulb, 396 + bulb), fill=color)
    draw.rounded_rectangle(box(372, 284, 396, 400), 12 * S, fill=RED)
    draw.ellipse(box(354, 366, 414, 426), fill=RED)
    TARGET.mkdir(exist_ok=True)
    for size, name in ((256, "icon.png"), (512, "icon@2x.png")):
        image.resize((size, size), Image.Resampling.LANCZOS).save(TARGET / name)


if __name__ == "__main__":
    main()
