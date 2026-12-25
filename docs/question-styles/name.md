# Not said yet (`K: name`)

A 45-second race to name items from a closed, finite list before anyone else
says them. Each item goes to the first arrival only and pays a quarter of the
question value (50 at 200). The round ends early if the whole list is cleared.
Reference: [packs/name.txt](../../packs/name.txt).

```
V: 200
K: name
Name a US state.
A: California | Cali
A: Massachusetts | Mass
A: New Hampshire
...
```

- Write a short, clear prompt ("Name a US state.", "Name a country in Africa.",
  "Name a Pixar film.") followed by the complete list of answers, one per `A:`
  line.
- Use only closed categories with an unambiguous complete list (states,
  countries of a continent, a studio's feature filmography, Olympic host cities,
  periodic table groups). Leave out open lists nobody can finish ("things in a
  kitchen").
- Put the display name first on each `A:` line and common alternate names after
  ` | ` (e.g., `A: Côte d'Ivoire | Ivory Coast | Cote d'Ivoire`,
  `A: Eswatini | Swaziland`).
- Do **not** add two-letter abbreviations (like `CA`, `MA`, `IN`, `AL`, `OR`)
  as aliases: an exact match fires immediately and would hijack players typing
  another word that starts with those two letters.
- Keep canonical names distinct after normalization (case, spaces, punctuation,
  diacritics, and a leading "the" before 3+ characters are ignored; digits are
  kept so sequels like `Toy Story 2` stay distinct from `Toy Story`).
- Aim for 15 to 60 items. Fewer than 12 clears too fast with a full room; past
  60 the board tiles get crowded on a smaller TV.
- Default `V: 200` (50 points per item) keeps a strong round competitive with a
  200-400 point buzz question without running away with the night.
