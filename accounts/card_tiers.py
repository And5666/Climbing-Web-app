"""All-time points turn the climber card from paper into foil.

The thresholds are deliberately generous at the bottom and steep at the
top.  Aurora is the year card: two walls x twelve monthly sets x about
34 climbs = 816 climbs; three quarters is 612; at the live average of
about 326 points a send that lands at roughly 200,000 points.
"""

CARD_TIERS = (
    {
        "key": "chalk",
        "name": "Chalk",
        "min_points": 0,
        "blurb": "Plain paper. Every card starts here.",
    },
    {
        "key": "tape",
        "name": "Tape",
        "min_points": 1000,
        "blurb": "A first glint of white foil.",
    },
    {
        "key": "granite",
        "name": "Granite",
        "min_points": 4000,
        "blurb": "Cool stone speckle.",
    },
    {
        "key": "bronze",
        "name": "Bronze",
        "min_points": 10000,
        "blurb": "Warm copper foil.",
    },
    {
        "key": "silver",
        "name": "Silver",
        "min_points": 20000,
        "blurb": "Bright silver foil.",
    },
    {
        "key": "gold",
        "name": "Gold",
        "min_points": 35000,
        "blurb": "Gold foil and a warm glow.",
    },
    {
        "key": "diamond",
        "name": "Diamond",
        "min_points": 90000,
        "blurb": "Icy facets and sparkle.",
    },
    {
        "key": "aurora",
        "name": "Aurora",
        "min_points": 200000,
        "blurb": "Iridescent, alive, the year card.",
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
