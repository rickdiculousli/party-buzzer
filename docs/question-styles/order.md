# In order

Every player puts four items in order on their phone. Each item in its right
place pays a quarter of the round value; all four right pay double the value
instead. Reference: [packs/order.txt](../../packs/order.txt).

```
V: 200
K: order
Oldest first
O: Nintendo = 1889
O: Betty White = 1922
O: Sliced bread = 1928
O: Chocolate chip cookies = 1938
```

- Write the prompt line as a short, clear direction: `Oldest first`, `Fastest
  first`, `Smallest to largest`, `North to south`.
- List exactly four `O:` lines in their **true order**, formatted `Item = fact`.
  Every surface shows them in one shared shuffled order that is never the true
  order.
- Every item needs the concise fact that places it (`1889`, `about 1450`,
  `565 km/h`, `45.4° N`). Verify every fact against a reliable source.
- No ties: the pack parser refuses two items with equal numeric facts or
  duplicate names. Avoid items whose order is genuinely disputed (such as the
  Nile versus the Amazon).
- Include at least one item in a place that surprises — a fact most players
  anchor in the wrong era, scale, or hemisphere. That single surprise carries
  the reveal.
- Keep item labels short (2–5 words) so all four cards read cleanly from across
  the room and fit comfortably on a phone screen.
- There is no `A:`, `C:`, or `U:` line: the four `O:` lines are the answer.
- Keep `K: order` to one or two questions a night; it is quieter than buzzing
  and works best as a change of pace.
