# Message Board

Notices and announcements for Outer Heaven [Remnant Division]:
https://remnantactual.github.io/MessageBoard/

Update it from Discord with CCN: `/a` → **Site** (Council only).

- **New notice**: the banner at the top. The newest notice replaces the last one.
- **New announcement**: a post with a title, listed below the banner.
- **SOTD**: today's song, from a YouTube link and an optional caption.
- **New project**: an entry on the Projects tab, with a status and an optional due date.
- **New lore**: an entry on the Lore tab.
- **Edit** and **Remove**: pick a post, a project, a lore entry or a recent song from the list.

An order posted with `/a` → **Order** scrolls in a bar under the header by itself, and comes down when it ends. The rest of the time the bar scrolls the text in `IDLE_TEXT`, near the top of the script in `index.html`.

Links to videos, music and pictures turn into players by themselves: YouTube, Vimeo, Streamable, TikTok, Spotify, and direct links to video, audio and image files. TikTok needs the full link, not the short `vm.tiktok.com` one.

New posts can also go to a Discord channel: pick one at the bottom of the form.

Two hidden lines can go at the top of a post. CCN's forms set them for you; by hand, they look like this:

- `<!-- date: 2026-12-09 -->` shows that date instead of the real one, and sorts the post by it.
- `<!-- look: NAME -->` gives the post its own look. NAME is one of: `signal` (green camera footage), `horizon` (black and white), `candle` (one lit candle), `terminal` (green console with a blinking cursor), `breach` (red alert with hazard stripes), `halo` (gold sigil over the title), `directive` (a Heaven Trials briefing on a green CRT screen), `token` (the triangle-eye token with a full-spectrum edge) or `glyph` (a band of glyphs over a silver title).

Posts titled `Project: ...` go on the Projects tab. Posts titled `Order: ...` scroll by in a bar under the header, in place of its usual text. Two hidden lines at the top of either one set:

- `<!-- status: active -->`, or `planned`, `paused` or `done`. Without one it's active. Done projects fold away under the list; an order only shows while it's active.
- `<!-- due: 2026-12-31 -->` shows a deadline. An order goes away once it has passed. CCN gives orders an exact time, like `2026-12-31T18:00Z`.

A post titled `Front: Terminids`, `Front: Automatons` or `Front: Illuminate` gives the whole board, Null Route included, that faction's colours while it's open: amber, red or violet. Close it to go back to green. The page never says which faction it is. An order can do the same while it's active, with `<!-- front: automatons -->` (or `terminids`, `illuminate`) at the top; an order's front wins over a Front post. To see a faction's colours on your own screen without changing anything, add `?front=automatons` to the page address (`?front=none` for the normal green).

Songs are kept together in issues titled `Songs` and the year. Use CCN for those rather than editing them by hand.

Behind the scenes each post is an issue in this repo, and the page only shows issues opened by `RemnantActual`. If the bot is down, do it here instead: [open an issue](https://github.com/RemnantActual/MessageBoard/issues/new) to post (start the title with `Notice:` for the banner, `Lore:` for the Lore tab, `Project:` for the Projects tab, `Order:` for the scrolling bar, or `Front:` for a faction's colours), edit it to change it, close it to take it down.

New posts can take a minute or so to show. Everything here is public.
