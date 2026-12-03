"""Check the neutral input fixture's gold rectangle is visible at camera center."""
import json
import sys
from PIL import Image

image = Image.open(sys.argv[1]).convert("RGB")
width, height = image.size
pixels = image.load()
points = [(x, y) for y in range(height) for x in range(width)
          if (lambda c: c[0] > 140 and c[1] > 90 and c[0] > c[1] and c[1] > c[2] * 1.2)(pixels[x, y])]
assert points, "No visible actor pixels"
left, right = min(x for x, _ in points), max(x for x, _ in points)
top, bottom = min(y for _, y in points), max(y for _, y in points)
assert abs((left + right + 1) / 2 - width / 2) <= 2, "Actor is not at accepted input position"
assert abs((top + bottom + 1) / 2 - height / 2) <= 2
expected = height * 2 / 18
assert abs(right - left + 1 - expected) <= 3
assert abs(bottom - top + 1 - expected) <= 3
print(json.dumps({"width": width, "height": height, "actorBounds": [left, top, right, bottom]}))
