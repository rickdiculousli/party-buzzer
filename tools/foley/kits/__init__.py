"""Per-kit studio sound registry."""
from kits import choice, closest, duel, ink, link, name, order, pin, points, poker, scores

SOUNDS = {
    **choice.SOUNDS,
    **closest.SOUNDS,
    **order.SOUNDS,
    **link.SOUNDS,
    **name.SOUNDS,
    **pin.SOUNDS,
    **points.SOUNDS,
    **scores.SOUNDS,
    **duel.SOUNDS,
    **ink.SOUNDS,
    **poker.SOUNDS,
}
