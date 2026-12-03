"""All-time points turn the climber card from paper into a trophy.

The thresholds are deliberately generous at the bottom and steep at the
top. Diamond is the year card: two walls x twelve monthly sets x about
34 climbs = 816 climbs; three quarters is 612; at the live average of
about 326 points a send that lands at roughly 200,000 points.
"""

CARD_TIERS = (
    {
        "key": "chalk",
        "name": "Chalk",
        "min_points": 0,
        "blurb": "Plain matte paper. Every card starts here.",
    },
    {
        "key": "slate",
        "name": "Slate",
        "min_points": 1000,
        "blurb": "Dark stone with a first, quiet sheen.",
    },
    {
        "key": "granite",
        "name": "Granite",
        "min_points": 4000,
        "blurb": "Speckled rock. Heavy, cool and built to last.",
    },
    {
        "key": "bronze",
        "name": "Bronze",
        "min_points": 10000,
        "blurb": "Warm brushed metal with a copper glow.",
    },
    {
        "key": "silver",
        "name": "Silver",
        "min_points": 20000,
        "blurb": "Bright chrome. The light really moves.",
    },
    {
        "key": "gold",
        "name": "Gold",
        "min_points": 35000,
        "blurb": "Radiant gold foil, unmistakable in the light.",
    },
    {
        "key": "platinum",
        "name": "Platinum",
        "min_points": 90000,
        "blurb": "Pale precious metal with an icy iridescent edge.",
    },
    {
        "key": "diamond",
        "name": "Diamond",
        "min_points": 200000,
        "blurb": "Faceted, prismatic, alive. The year card.",
    },
)


def tier_for_points(points):
    """The tier a climber has reached with their all-time points."""
    points = int(points or 0)
    reached = CARD_TIERS[0]
    for tier in CARD_TIERS:
        if points >= tier["min_points"]:
            reached = tier
    return reached


def next_tier(points):
    """The next locked tier, or None at the top."""
    points = int(points or 0)
    for tier in CARD_TIERS:
        if points < tier["min_points"]:
            return tier
    return None


def tiers_for_points(points):
    """Every tier with the current/unlocked state for the collection."""
    points = int(points or 0)
    current = tier_for_points(points)
    rows = []
    for tier in CARD_TIERS:
        row = dict(tier)
        row["current"] = tier["key"] == current["key"]
        row["unlocked"] = points >= tier["min_points"]
        rows.append(row)
    return rows


def tier_gained(before_points, after_points):
    """The tier crossed between two totals, or None if nothing changed."""
    before = tier_for_points(before_points)
    after = tier_for_points(after_points)
    if before["key"] == after["key"]:
        return None
    return {
        "key": after["key"],
        "name": after["name"],
        "blurb": after["blurb"],
        "min_points": after["min_points"],
        "points": int(after_points or 0),
        "previous": before["name"],
    }
