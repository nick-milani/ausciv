"""Mission battle maps: the windows of the strategic map that missions are fought on (game design, not data).

Each battle map is a rectangle of 1 km cells, `size_km` wide and tall, centred on a lon/lat point. Its top-left
corner is snapped to whole map km so cell (i, j) covers map km [x0 + i, x0 + i + 1) × [y0 + j, y0 + j + 1).
`etopo_tactical` downloads full-resolution ETOPO1 for each window (plus a margin) and the `tactical` builder turns
it into web/data/tactical/<id>.json.
"""

from __future__ import annotations

# id: (name, theatre, centre (lon, lat), (width km, height km))
BATTLE_MAPS = {
    # Mission 1 and the M2 test map: the coast around Karratha and Dampier, the tidal flats, the Fortescue and
    # Maitland plains and the first ranges of the Chichester and Hamersley country inland.
    "pilbara": ("Pilbara: Karratha hinterland", "desert", (117.20, -21.05), (128, 96)),
    # Mission 1 (both sides): Port Hedland, the iron-ore port, ~200 km east of the prologue's Karratha battlefield:
    # the harbour and its spit, the salt flats and the Turner and Yule river plains running inland.
    "port_hedland": ("Pilbara: Port Hedland", "desert", (118.62, -20.42), (128, 96)),
    # Mission 3 (Portland, a water invasion): Portland and the smelter on Point Danger, the capes (Nelson and
    # Bridgewater) and Discovery Bay to the west, Bass Strait to the south, the grazing land and plantations inland.
    "portland": ("Victoria: Portland and Bridgewater Bay", "coast", (141.48, -38.16), (128, 96)),
    # The Collective's Mission 2, Spodumene: Greenbushes, the lithium mine in the jarrah forest hills of the south-west,
    # with the Blackwood valley and the coastal plain towards Bunbury.
    "greenbushes": ("South-west WA: Greenbushes", "forest", (116.0, -33.85), (128, 96)),
    # The Deep Seam's Mission 2, Offshore: the Dampier Archipelago and the Burrup, rocky islands and open sea.
    "dampier": ("Pilbara: Dampier Archipelago", "desert", (116.75, -20.55), (128, 96)),
    # The Collective's Mission 3, The Factory Coast: Kwinana, Perth's industrial strip on Cockburn Sound, with the
    # refinery, rail yards and Garden Island offshore, the coastal plain and the Darling Scarp's foot inland.
    "kwinana": ("Perth: Kwinana and Cockburn Sound", "coast", (115.82, -32.22), (128, 96)),
    # The Deep Seam's Mission 3, Wet Season: Darwin harbour, the mangrove arms of the estuary and the tropical
    # woodland around it.
    "darwin": ("Top End: Darwin harbour", "tropics", (130.9, -12.5), (128, 96)),
    # The rest of the two campaigns (docs/STORY.md "Two campaigns, ten missions each").
    "spencer_gulf": ("SA: Spencer Gulf, Whyalla to Port Augusta", "desert", (137.68, -32.78), (128, 96)),
    "nullarbor": ("The Nullarbor and the Bight", "nullarbor", (129.9, -31.45), (128, 96)),
    "latrobe": ("Victoria: the Latrobe Valley", "coast", (146.45, -38.2), (128, 96)),
    "snowy": ("NSW: the Snowy Mountains", "alpine", (148.42, -35.98), (128, 96)),
    "hunter": ("NSW: Newcastle and the Hunter", "coast", (151.6, -32.85), (128, 96)),
    "coober_pedy": ("SA: Coober Pedy", "desert", (134.75, -29.0), (128, 96)),
    "mount_isa": ("Queensland: Mount Isa", "desert", (139.49, -20.73), (128, 96)),
    "tasmania_nw": ("Tasmania: the north-west coast", "forest", (145.45, -40.95), (128, 96)),
    "riverland": ("SA: the Riverland", "coast", (140.6, -34.2), (128, 96)),
    "gold_coast": ("Queensland: the Gold Coast", "coast", (153.38, -28.0), (128, 96)),
    "snowy_south": ("NSW: the Snowy, Jindabyne and the Thredbo valley", "alpine", (148.5, -36.4), (128, 96)),
}

MARGIN_DEG = 0.35  # extra ETOPO1 around each window, so interpolation never runs off the samples


def lonlat_window(centre, size_km, margin=MARGIN_DEG):
    """A generous lon/lat box around a battle map (km → degrees at its latitude), for downloading samples."""
    import math

    lon, lat = centre
    w, h = size_km
    dlat = h / 2 / 111.0
    dlon = w / 2 / (111.0 * math.cos(math.radians(lat)))
    return (round(lon - dlon - margin, 2), round(lat - dlat - margin, 2), round(lon + dlon + margin, 2), round(lat + dlat + margin, 2))
