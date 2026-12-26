# Pin it

Every player spins a globe on their phone to place a pin on the target spot.
The nearest pin takes 2.5× the round value (500 at 200); everyone else within
1,000 km takes half of that (250 at 200). If nobody lands within 1,000 km, the
ring keeps growing until it catches the nearest pin. Ties share. Reference:
[packs/pin.txt](../../packs/pin.txt).

```
V: 200
K: pin
Where is Timbuktu?
A: 16.7666, -3.0026 | Timbuktu, Mali

V: 200
K: pin
I: images/eiffel-tower.jpg
Where is this landmark?
A: 48.8584, 2.2945 | Eiffel Tower, Paris
```

- Set `K: pin` and write a short, direct question (`Where is Timbuktu?`,
  `Where did the Titanic sink?`), attach a skyline, notable building or
  landmark photo with `I: images/...` (with or without a text line), or combine
  both. The question and photo stay on the board through the reveal.
- Format `A:` as `latitude, longitude | Place name` in signed decimal degrees
  (`-90` to `90` for latitude, `-180` to `180` for longitude). The name after
  `|` is what lands on the atlas at the reveal and on the host desk.
- Verify every coordinate against a reliable gazetteer. Use a real point
  (city centre, monument, wreck site, island peak), not a country centroid
  unless the question asks for a country.
- Pick places everyone has heard of whose true location surprises or splits the
  room — historic cities, famous islands, shipwrecks, skylines, notable
  buildings, landmarks. Spread a pack across continents, oceans and latitudes.
- Do not add `C:`, `U:`, `O:`, or `T:`/`F:` lines; `K: pin` uses only the
  question prompt, an optional `I:` image, and `A:`.
- Avoid places that are whole continents or regions too wide for a 1,000 km
  ring to feel fair.
