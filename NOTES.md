# nop-indieweb — notes

Read this first on any Mac. Newest entries at the top. Longer-term plans live
in ROADMAP.md, how to work here in CLAUDE.md.






## Syndication policy step 1 (18 Dec 2026, local, develop)

- Posts with no platform selection of their own now follow their kind
  (`Syndication_Manager::SITE_ONLY_KINDS`): bookmark, quote, watch, like, listen, collection,
  camera, exercise and repost stay on the site; checkins go out only with a photo (thumbnail,
  `nop_indieweb_photos`/`_photo_ids` meta, or an image/gallery/photos block). Skips are
  journalled (`reason: kind`) so the post shows why. Filter: `nop_indieweb_syndicate_by_default`.
- Replies go only where they thread: Mastodon and Bluesky return "doesn't apply" when the target
  can't be resolved on that platform; Tumblr no longer takes replies.
- /post starts each kind from its default ticks (keeps your ticks while the kind stays the same);
  the editor sidebar starts site-only kinds unticked. A checkin in the editor shows ticked and the
  server applies the photo rule.
- Checked: PHPUnit 95, PHPStan clean, lint clean, /post smoke 8/8; publish cases with a stand-in
  platform (like skipped, like with a pick sent, note sent, note "none" silent, checkin without
  photo skipped, with photo sent); /post ticks per kind with stand-in platforms. Not checked: the
  editor sidebar in a browser (no platforms switched on locally) and real reply threading
  (needs the live accounts).
- Next: step 2, native boosts for reposts (Mastodon reblog, Bluesky repost).

## AI-era review: roadmap reordered + AI policy split (18 Dec 2026, local, develop)

- `block_ai_training` now blocks training crawlers only. Removed from the list: ChatGPT-User,
  OAI-SearchBot, Claude-Web, PerplexityBot, YouBot (they fetch for a person asking an assistant
  and link back). Checked local robots.txt: 17 training agents, noai meta unchanged.
- ROADMAP.md: new "Planned" order agreed with Neil: (1) kind-aware syndication policy,
  (2) unified date archives → On This Day → yearly review, (3) trusted senders for webmentions,
  then Vouch, (4) per-kind feeds + JSON Feed, (5) photo provenance line. Parked/rejected items
  listed under Planned. Bluesky DID-on-domain was already done by DNS TXT; moved to Done.
- **18 Dec 2026:** deployed ec9c3c5 to production (`plugins/nop-indieweb`, via dev first);
  verified server checkout, live robots.txt (17 training agents, fetchers gone), SG cache purged,
  home and Logbook 200 with no errors (checked from the server: SG's captcha answers outside curl).
- Next: start the syndication policy. Open decisions for it are in ROADMAP (bookmarks, watches, reposts,
  cross-platform replies).
- Open: SiteGround's bot protection (sgcaptcha) answered a plain curl of /.well-known/ with a
  captcha page, so it may stop AI fetchers whatever robots.txt says. Worth checking. Neil to send
  SiteGround a ticket (visitors see it more than once a day; ask to disable it for the site).
  If they refuse, Cloudflare in front is the route to per-bot control.

## /post: teletext ticker flat, full-bleed and draggable (14 Dec 2026, live in 0.13.2)

- The next-match ticker: flush with the screen edges straight under the kind strip, flat black, no
  border, corners or shadow; type and label in the light paper colour (`--tt-paper`) not white.
- Same motion as the masthead: the masthead's crawl code is now `makeCrawl( track, durProp )`
  (CSS `ticker-crawl` at rest, JS during a drag/flick, 24px/s); the masthead and the ticker each
  use one. The card redraws only when its HTML changes, so the minute's poll doesn't reset it.
- **14 Dec 2026:** deployed 76c3127 (0.13.2) to production; verified server checkout, version, home and Logbook 200, no errors.

## /post: next match as a teletext ticker (14 Dec 2026, live in 0.13.1)

- Off match day the Match screen shows a black ticker: a fixed inverse NEXT MATCH label and the
  fixture (teams · competition · ground · date and KO · countdown) crawling past in Bedstead, a
  public-domain teletext face (assets/fonts/bedstead, 4.7 KB WOFF2 subset; README there). Black and
  white only (Neil: no colours); tokens `--tt-black`, `--tt-white`, `--teletext` in the app's token
  block. Reduced motion: still, one item per line. Match-day and live cards unchanged.

## 0.13.0 live (14 Dec 2026)

- **14 Dec 2026:** deployed 00930e5 (0.13.0) to production (`plugins/nop-indieweb`); verified the
  server checkout and plugin version, home and Logbook 200 with no errors, /post redirects to
  login, match + match/start routes live. DB backup first:
  `~/backups/neilrocks-db-20261214-pre-nop-0.13.sql.gz` (26 MB, gzip -t ok).
- Data scripts on live, **dry run only so far** (waiting on Neil):
  - retire-categories-except-work: 13 categories, 18,064 post links (Journal 15,004), 13 service
    settings; Work has 0 posts on live.
  - merge-subjects: 185 tags into subjects (1,324 links), 1,340 deleted, 43 kept (23 places,
    20 unsorted).
  - Not run: seed-cameras (no dry run; placeholder photos, Instax image copyrighted) and
    assign-cameras (needs the camera posts). Waiting on Neil's camera answers.

## /post: Match kind and Start match (14 Dec 2026, local only)

- Match is now a kind tile on /post (ink: charcoal). The match card shows only on the Match
  screen, first under the kind strip; other kinds never see scores. It polls only while shown.
- Match day: card says MATCH DAY · kick-off countdown + Start match → `POST nop-indieweb/v1/match/start`
  (`Match_Day::start_route()`: today's fixture, any time up to kick-off + 150 min; creates the match
  post and syncs). `open_match()` finds a match in its window or started early (kick-off within 18h).
- Live: score, minute, last 3 events, "Your take joins the match at [67] HT FT", your takes.
  Each take posts as a note (post-kind note) with #UTB, nop-match and nop-match-minute; Post before
  Start says "Start the match first." No checkbox any more: on the Match screen everything ties.
- Off match day: Next game · N days to go. The old auto card above the strip on every kind is gone.
- Pre-kick-off takes get no minute (clock gives ''). #UTB notes posted from other kinds still
  become takes in the window, as before.
- Checked: mocked flow (start → live → take payload), unit 12/12, smoke 8/8, PHPUnit 95, PHPStan clean.

## Dev: this season's matches backfilled (14 Dec 2026)

- On dev (blog 28) created match posts 24975–24998: all 24 Boro games played 2026-27 (7 Aug –
  12 Dec), author user 1, dated at kick-off, synced from ESPN (score, HT, events, line-ups),
  status ft. No closing takes (full_time skips matches over a day old). The 5 Cardiff #UTB notes
  (24864–24871) gathered as takes on 24988. Only Cardiff had #UTB notes on dev/live; the Preston
  takes exist only locally. Dev reaches ESPN (fixture lookup worked).
- Seen on dev: "FULL TIMEEFL" and "BOROT. CONWAY": the space between inline parts is lost there
  (fine locally). Likely SiteGround's HTML minify collapsing whitespace: fix in the theme with a
  margin or a separator, not a space.

## To do: Boro highlights (Neil, 13 Dec)

- Once Boro's official YouTube channel posts a match's highlights, add the video to the match post
  automatically. Likely: the channel's public RSS feed (youtube.com/feeds/videos.xml?channel_id=…,
  no API key), checked by a scheduled job for a day or two after full time, matching the title on
  the opponent's name; store the video URL as match meta and let the theme show it (core embed).

## Match card on /post (13 Dec 2026, local only)

- /post shows a match card above the kind strip, filled from `GET nop-indieweb/v1/match`
  (`Match_Day::card()`, publish_posts only), asked again every 60s while the page is visible.
  States: `live` (a match post is open: score, minute, last 3 events, your takes with Edit
  links), `today` (within the hour before kick-off, no match post yet: the first note
  starts it, as before), `next` (next game + countdown, from ESPN's
  `{league}/teams/369/schedule?fixture=true`, cached 6h; team id filter
  `nop_indieweb_match_team_id`), `none` (card hidden).
- A note posted while the card is live/today (box ticked) adds #UTB and sends `nop-match`
  + `nop-match-minute` (the live minute, or one typed/tapped: HT, FT, 72). `from_composer()`
  on `nop_indieweb_post_created` ties it explicitly, so a take sent late from the offline
  queue still joins its match with the minute it was written. A typed "67'" in the text still wins.
- sync() now stores ESPN's clock (`nop_indieweb_match_clock`, value + when); the card
  uses it while under 3 minutes old, else the clock guess.
- Checked: smoke test 8/8, unit 12/12, PHPUnit 95 OK, PHPStan clean, mocked post payload
  correct. Local test post #5109 (a card test take on #5076): delete with the others.
- Next: Neil to try it on a real match (Boro v Portsmouth, Sat 19 Dec 15:00). Not built:
  quick-start text ("Goal!"), a "Start match" button outside the window.

## Short names from ESPN (13 Dec 2026, local only)

- `match_dateline` field (Entry_Fields): "Deepdale · Sat 12 Dec · KO 12:30", for the theme's
  newspaper dateline on the match timeline's head. `match_kicker` is now the competition
  alone, by its proper name (EFL Championship, EFL League One, FA Cup, Carabao Cup).
- Browse: `<main>` bound aria-modal to `state.entryModal` (true or no attribute), not
  `state.entryOpen`: a closed entry wrote aria-modal="false" on a single page's main (axe critical).
- Match Lineup labels use `match_*_short` (Preston, Boro), falling back to the ESPN code.
- Match Timeline adds a half-time row (`is-half-time`), set as the full-time row (HT, blank label, bold "Half-time score: …") once
  `match_ht_score` is set, in "all" and "events", not key moments; sorts before HT takes.

- Match sync and create now store ESPN's `team.shortDisplayName` as
  `nop_indieweb_match_home_espn_short` / `_away_espn_short` ("Preston", "Boro",
  "Accrington", "Crewe", "Spurs"). `match_*_short` order: set on the match, else the
  `nop_indieweb_match_short_names` list (Neil's own: Boro, Forest…), else ESPN's, else
  `Match_Clock::short_name()`. Why: Orange Peel's print scoreboard sizes the type off the
  longer name; measured over all 92 clubs (13 Dec), ESPN's names top out at
  "Fleetwood Town 3" 6.7em (the rule's worst was "Accrington Stanley 3" 8.1em); every
  Championship and PL name fits in 5.9em. ESPN quirks the list could override:
  "C Palace", "Nottm Forest" (already Forest), "Sheffield Wed", "Oxford Utd",
  "Bristol City", "York City". Local #5076 synced. PHPUnit 95 OK, PHPStan clean.
  Older match posts get the names on their next sync. The list's Preston entry is now
  redundant (kept).

## Match data from ESPN (12 Dec 2026, local only)

- **RESUME HERE:** API-Football dropped: its free plan covers only the
  2022–2024 seasons (and fixtures now need a season). Match_Day reads ESPN's
  public soccer JSON instead (no key): `{league}/scoreboard?dates=` finds the
  game (eng.2, eng.1, eng.fa, eng.league_cup; filter
  `nop_indieweb_match_leagues`), `{league}/summary?event=` gives score,
  status, venue and keyEvents; `Match_Events::from_espn()` (tested) maps them,
  `half_time()` works out the HT score. New meta `nop_indieweb_match_league`.
  ESPN 403s WordPress's user agent, so requests send `nop-indieweb/<ver>`.
  Health check "ESPN football" watches the scoreboard's shape. The API key
  field added earlier today was removed (settings app back as before; the key
  Neil saved locally was deleted from the option). Tested live on Preston v
  Boro: local match post #5076 with score, HT, venue, goals+assists, cards,
  subs, and a test take #5077 at 80'. Unofficial feed: could change. Old
  local match posts (Wrexham v Boro) hold API-Football ids and won't sync.
  **Gather (added same day):** `wp nop-indieweb match gather <id>` (dry
  run; `--apply`, `--any` for notes without #UTB) makes takes of notes posted
  from an hour before kick-off to 150 min after that aren't takes yet: for
  notes posted before the match post existed (today's Preston game on live:
  after the release, `match start --date=2026-12-12` then `match gather`).
  Only stamps meta, never posts out. Tested locally (#5078 became a 36' take).
  **Takes show who said them (same day):** each take in the match timeline
  has its author's avatar and name at the start of its first line, like a
  comment (an h-card, core
  get_avatar, so the face is the account's Gravatar); not on the automated
  full-time take. Locally it reads "admin" with a grey placeholder because
  imported posts belong to Studio's admin user.
  **Timeline wording (same day):** events are a bold label ("Goal!",
  "Yellow card") plus a softer detail span; subs a side makes in the same
  minute share a row ("Joseph for Strelec, Sarmiento for Castledine"). The
  kicker field now reads "Championship · Deepdale · Sat 12 Dec, 12:30".
  Orange Peel's match typography commit relies on both. **Redesign (same
  day):** the timeline's style.css is now a live-text layout (one column,
  minute tab hanging from a full-width rule, goals "Goal! 0–1" on their own
  line, takes tinted), one type size, all in currentColor; the goal's running
  score moved from under the minute into its label. **Third pass:** back to
  a table (minute column, hairline rows, no tint, goal label inline). Team
  codes: `nop_indieweb_match_home_code` / `_away_code` from ESPN's
  `team.abbreviation` (stored on create and sync); fields `match_home_code`,
  `match_away_code`, `match_scoreline` ("PNE 1–3 BORO"); filter
  `nop_indieweb_match_codes` overrides (default Middlesbrough → BORO).
  Also `match_score_mid` ("1–3" or "v") and `match_scorers_*_list` (one
  scorer a line, "T. Small (59′)", from `Match_Events::scorers( $e, true )`,
  tested) for the three-cell scoreboard.
  **Formation pitch (same day):** new block `nop-indieweb/match-lineup`.
  Sync stores ESPN's `rosters` as `nop_indieweb_match_lineups` (per side:
  formation + players {place, jersey, name, position, starter}) via
  `Match_Lineup::from_espn()`. `Match_Lineup::lines()` lays starters out from
  ESPN's Opta-style formation places (table `PLACES`, checked for 4-2-3-1 and
  3-4-2-1 on 12 Dec), else from positions (G, CD-L, RB, AM-R…). `marks()`
  reads goals, cards and subs from the stored events. One pitch: home at the
  top attacking down, away from the bottom; ball per goal, card, ↓minute off;
  an "on:" line per side under it (subs carry their marks there). Card
  colours: tokens `--nop-card-yellow` / `--nop-card-red`. Tests in
  MatchLineupTest.php. **Open:** add `PLACES` rows as new formations show up
  (4-4-2, 4-3-3, 3-5-2…; the fallback works but may order a line oddly);
  line-ups appear on ESPN about an hour before kick-off.
  **Two halves (same day, replaces the horizontal pitch):** a panel per side
  (code + formation, its own half with the keeper at the top, the centre
  circle's half at the foot, "On:" subs under it), in a grid that wraps
  (min 20rem a panel): side by side on the page, stacked on phones and in the
  pop-up. No container query, no turned pitch, no away reversal. Faint
  mowing stripes (`--nop-pitch-stripe`, 2.5% ink).
  **Ground photos (12 Dec):** fields `match_ground_url` / `match_ground_credit`
  (Entry_Fields) read the attachment whose meta `nop_indieweb_ground` equals the
  match's venue (ESPN's name); its caption is the credit. Set on an attachment
  with `studio wp post meta update <id> nop_indieweb_ground "Deepdale"`
  (`nop_indieweb_ground_source` keeps the source page). Local: Deepdale #5088
  (domfell, Flickr, CC BY 2.0, 1024px only), Racecourse Ground #5089 (John
  Lord, Commons, CC BY 2.0). Rule: from the stand, across the pitch; CC BY /
  BY-SA / CC0 only. **Open:** a UI for tagging (attachment field), and the
  photos need adding on live by hand.
  **Open:** which side ESPN files an own goal under (assumed the player's
  team, as before); check on the first one. **Next:** push to dev, then the
  release (wp-deploy), then watch a real match thread on live.

## From filter (12 Dec 2026, on dev)

- New taxonomy `nop_from` (`Kind\From_Taxonomy`): where a
  post was first posted, an index of its `nop_indieweb_platform` (or, where
  that is missing/`entries`, `nop_indieweb_service`: strava, letterboxd,
  health-auto-export → Apple Health); anything else is This site. Set on save
  and when either meta changes. `bin/assign-from.php` (dry run unless
  `apply`) backfills; then `wp transient delete --all`. Wall_Filters reads
  `?from=twitter,swarm` (any of them), with counts, chips, Clear all; a From
  pill counts among the other From choices (widens), like kinds. Fixed on the
  way: the main query now always keeps the Logbook-kinds clause (a From-only
  view let in a non-Logbook kind). Unit test FromTaxonomyTest (89 OK),
  PHPStan clean. Local applied (2,026 posts). Dev mix (read 12 Dec): Twitter
  11,977, Instagram 2,012, Facebook 1,801, Swarm 1,523, Strava 235, This site
  ~225, Dribbble 90, Tumblr 34, Mastodon 26, Bluesky 16, Apple Health 7,
  Letterboxd 6, Pixelfed 3. On dev 12 Dec, backfill applied (18,016 posts).

## Years filter + On this day (12 Dec 2026, on dev)

- New block `nop-indieweb/years` (blocks/years): On this
  day, then every year newest first, each a pill with its count among the
  other filters (same markup as the kind pills, so the theme's pill class
  styles it); a chosen year shows its months. Tried first as a bar chart
  (year strip) and dropped: Neil wants pills, and time last, as it narrows
  rather than starts a search. Filters in `Wall_Filters`: `?when=2012` /
  `?when=2012-05` and `?on=12-12` (not `day`: core owns it). Kind and tag
  counts, chips, Clear all, search's hidden fields and cached counts carry
  the date; `periods()` counts by year or month (SUBSTRING: SQLite and
  MySQL). browse.js swaps the wall in place. Checked locally (desktop,
  phone, months, click-through, no reload, no JS errors); PHPStan clean,
  PHPUnit 86 OK. On dev 12 Dec, checked there on the full archive.
- **Next (filter plan, Orange Peel STRUCTURE.md):** split Tags into About and
  Where, hide replies/reposts by default, From row; then the sentence summary
  and entries linking back into the filters.

## Subject merge on dev (12 Dec 2026)

- `bin/merge-subjects.php apply` run on dev, then
  `hashtags-to-tags.php apply` (289 posts gained 387 subject links), transients
  cleared, SG cache purged. Dev's tags: 1,580 → 60 (18 subjects, 23 places,
  19 unsorted). Re-run finds nothing. Backup of dev's term tables before it:
  server `~/backups/dev-terms-before-subject-merge-20261212.sql` (prefix fxb_28_).
  Logbook filter bar on dev now shows the subjects.
- **Waiting on Neil:** where the 19 unsorted go (clayton, gif, Halloween,
  HolyJubilE3, hprodeo, KyrgiosTsitsipas, lobo, Narable, Nature, NewYearsEve,
  picasso, retro, SINNEAD, Social Media, themac, THESLIDER, trex, Vault Artist
  Studios, Video).
- **Next:** hide replies/reposts by default, then the From and Year filters
  (STRUCTURE.md steps 4–6). Live merge waits for From.

## WordPress 7.2 work (9 Dec 2026, on dev)

- On `develop` and on dev (checked 12 Dec). Pairs with Orange Peel `main` of the same day. Local site on
  WP 7.2. Compatibility: no 7.2 deprecations used; PHPStan clean, PHPUnit 86 OK.
- **Shuffle link** (`Wall_Filters::mark()`, class `nop-wall-shuffle`): href is
  the current view plus `random` (core 7.2 redirects to one of its posts);
  removed before 7.2, if random redirects are off, or on a core search.
  Seen on dev 12 Dec: `/logbook/?random` redirects to one post. No JS errors.
- **Busy wall:** `state.wallBusy` (browse.js) reads core/router's
  `state.navigating` and `state.initiator` (7.2); the wall's own navigations
  name themselves `nop-indieweb/wall`, entries `nop-indieweb/entry`, so
  opening an entry never dims the wall. Bound as `aria-busy` on the wall's
  <main>; overlay.css fades the posts after 200 ms. Before 7.2: never busy.
  **Seen on dev 12 Dec (headless Chromium, slowed network):** a filter
  pill sets aria-busy and fades the posts to 0.45, then back; opening an
  entry never sets it. Pagination sets aria-busy too, but the fade never
  shows: `withTransition()` starts the view transition before the fetch,
  so the old page stays frozen on screen for the whole wait. **Open:**
  fetch first, then transition (e.g. core/router `prefetch` before
  `withTransition`), or accept it for pagination.
- **Ability `nop-indieweb/draft-entry`** (`includes/class-abilities.php`):
  Micropub properties (content, name, bookmark-of, like-of, in-reply-to,
  repost-of, category) through the same services as the phone; always a
  draft, so nothing syndicates until Neil publishes. `edit_posts`. Tested
  (note, bookmark, empty input, logged out); test drafts trashed. Needs an MCP
  adapter on the site for Claude to call it remotely.
- Version not bumped (still 0.12.0); bump on release.

## Where we are (16 Nov 2026)

- **RESUME HERE (16 Nov):** all on `develop` and on dev (pushed 16 Nov, CI
  green); live is still 0.10.2 (38 commits on develop not on main). New on dev
  16 Nov: Camera kind + 14 camera posts seeded, `nop_camera` taxonomy (36 posts
  tagged on dev by `bin/assign-cameras.php apply`), camera fields in
  Entry_Fields (camera_line links the camera), Photos block `stack` layout.
  **Waiting on Neil:** which cameras were sold (status had + dates), acquired
  dates, own photos to replace placeholders (Instax Mini 99 image is
  copyrighted: dev/local only); plus the 14 Nov items below (SG Optimizer on
  dev, 19 unsorted tags, the live-photos cleanup script). **Next:** a Camera
  filter on the Logbook; going live is the wp-deploy skill, then on live
  `bin/seed-cameras.php` and `bin/assign-cameras.php` (dry run first).

- **16 Nov, Photos block `stack` layout (on `develop`, on dev).** Every
  photo whole at its own shape, one under another, the map last, each in the
  lightbox; `is-one` when there is a single picture. Orange Peel's single post
  uses it (the overlay keeps the strip). block.json enum, render.php, style.css.

- **16 Nov, Camera taxonomy (on `develop`, on dev).** New
  `nop_camera` taxonomy (`includes/kind/class-camera-taxonomy.php`), URLs
  `/camera/{slug}/`, one term per camera post (same slug, kept in step on save).
  Posts get cameras from their photos' EXIF (`image_meta['camera']`: photo
  ids, featured image, Image blocks) matched to `camera_exif_model`; only ever
  adds, so film cameras ticked by hand stay; camera posts are skipped.
  `bin/assign-cameras.php` backfills (dry run unless `apply`; local: 1 post).
  Five iPhones added to the seed (15 Pro, 14 Pro, 12 mini, 11 no image, 7);
  R5 count 2 (new field `nop_indieweb_collection_count`, one post per model).
  Entry_Fields gains camera_type/format/mount/year, camera_owned ("Owned ×2 ·
  since Jul 2025"), camera_image_credit, camera_photos_label/url. A Query Loop
  with `"nopCamera":true` lists posts taken with the camera on screen. Icons
  camera, aperture, seal-check, kind-camera. Orange Peel has the page.
  **Live:** after deploy run seed-cameras.php, then assign-cameras.php (dry
  run first). **Next:** a Camera filter on the Logbook.
  **Dev done 16 Nov:** 14 cameras seeded (Instax placeholder uploaded by hand),
  backfill applied: 36 posts (iPhone 15 Pro 31, 14 Pro 2, R5 2, 12 mini 1).
  Then `camera_line` links the tagged camera to its page (else the EXIF model,
  unlinked), and new `camera_name` (linked tagged cameras, any kind).

- **16 Nov, Camera collection (on `develop`, not pushed; local only).** New
  kind Camera under Collection, 10 new meta fields (collection_status/acquired/
  parted shared; camera_make/model/exif_model/type/format/mount/year), shown as
  plain fields in the Post Kind panel. `bin/seed-cameras.php` made 9 local
  posts (#5045–5061): EOS R5, EOS R, 70D, 550D, EOS 600, Canonet QL17 GIII,
  Demi EE17, Mamiya RB67 Pro SD, Instax Mini 99, with Wikimedia Commons
  placeholders (credit + licence in the image caption). Instax Mini 99 has no
  free image: Neil's product shot from Downloads (#5062) is on local only,
  captioned as a placeholder. It's copyrighted, so replace it before live. Re-run skips existing posts. All marked owned.
  **For Neil:** which were sold (status had + parted); acquired dates; check
  "Canon 600" = EOS 600; own photos to replace placeholders. **Next:** a spec
  block on the single (fields + image credit; the caption isn't shown yet),
  the camera listing its photos by EXIF model, breadcrumb on /kind/camera/
  reads Collection / Logbook / Camera. Live needs the seed run after deploy.

- **Earlier (14 Nov):** everything below is on `develop` and on dev
  (pushed 14 Nov); live is still 0.10.2. On dev, not live: 0.11.0 categories,
  0.12.0 Match, the subject hashtag rule + `bin/merge-subjects.php`, the photo
  work (phone shrink, Photo_Metadata, colour profiles, Bluesky 2048px).
  Waiting on Neil: (1) OK to change SiteGround Optimizer on dev: image
  compression off, backups off, WebP kept; then post a photo and compare with
  #24946; (2) the 19 unsorted tags + 7 left-out names (list below) before the
  merge runs on live; (3) whether to write the dry-run script that cleans
  live's existing photo originals (#24934 has GPS in a public file).

- **14 Nov, photos: shrink on the phone, keep the details, no location in files**
  (on `develop`, not pushed). `/post` shrinks JPEGs to 2560px before upload
  (`shrinkJpeg()` in uploadMedia: ~5 MB → ~1 MB), carrying the EXIF block across
  with orientation reset. New `Media\Photo_Metadata`: on upload adds make, lens,
  35mm focal length, exposure compensation/mode, metering, flash, white balance,
  time zone, software to `image_meta` (core already has camera, aperture, focal
  length, ISO, shutter, date, credit, copyright); location goes to protected meta
  `_nop_indieweb_photo_location` (not in REST); deletes the full-size original;
  strips EXIF/XMP/IPTC from every JPEG losslessly, ICC kept. Applies to every
  upload route (REST, Micropub media, importers). Tested: headless Chrome shrink
  (orientation 6 photo comes out upright) + local import of both sizes. Not yet
  tested on the iPhone's Safari. Live check 12 Nov: phone uploads arrive full
  size (up to 9 MB); one original (#24934) has GPS in a public file.
  **Open:** (1) a dry-run script for live's existing photos (pull the details
  and location into meta, strip, delete originals); (2) the Shortcut still
  sends full size (fine: the server does the rest).
- **14 Nov, iPhone test on dev passed** (post #24946: 1920×2560, 929 KB
  uploaded, details saved, files clean). Found: SiteGround Optimizer keeps a
  `.bak` of each upload (with EXIF) and re-compresses lossy (929 → 223 KB;
  dev settings: compression_level 2, quality_type lossy, backup_media 1,
  webp 85). **Then, for quality:** every size gets back the colour profile of
  the photo it was made from (GD drops it but keeps the pixel values, so P3
  showed flat); `.bak` copies are stripped too; Bluesky tries the 2048px size
  before 1000px (it shows up to 2000px). Proposed to Neil, not done: SG image
  compression off and backups off on dev, keep its WebP (85); pages already
  load the srcset sizes (GD q82) and WebP, so the 2560 main can stay q90.

- **12 Nov, Kind\Hashtags reworked (on `develop`, not pushed):** a hashtag now
  files a post only if it is one of a subject's names: `Hashtags::SUBJECTS`
  holds the 18 subjects from the theme's STRUCTURE.md (#UTB → Boro, #WebDesign →
  Web). Matching ignores case, spaces and punctuation; any other hashtag stays a
  word. Filter `nop_indieweb_subjects`. `bin/hashtags-to-tags.php` uses the same
  rule (local dry run: 9 posts gain Boro, nothing else). PHPUnit 77 + PHPStan
  clean. Dev has been running the old every-hashtag rule since the 12 Nov push,
  so posts saved there may carry stray tags; the merge script will clear them.
- **12 Nov, subject merge script built: `bin/merge-subjects.php`** (dry run
  unless given `apply`). A subject's names merge into its tag (BORO renamed
  Boro, UTB merged in); place tags are KEPT until Place is built; the drop
  list and tags on 2 posts or fewer are deleted; anything else on 3+ posts is
  kept and listed for you to sort. Then `hashtags-to-tags.php apply` and
  `wp transient delete --all`. Tested on local: second run finds nothing.
  **Local's tags were changed by that test** (37 tags left, from 56; test
  data). The `wp db export` before it failed and wasn't checked first, so
  there is no copy of local's tags from before the test. Nearest copy:
  `~/Studio/_backups/neilorangepeel-before-retire-categories-2026-11-07.sql`.
  State after the test: `~/Studio/_backups/neilorangepeel-after-subject-merge-2026-11-12.ht.sqlite`.
- **12 Nov, live dry run (read-only; a self-contained copy piped over SSH with
  apply hard-off, nothing uploaded):** 135 tags merge into the 18 subjects
  (1,266 post links), 1,390 deleted (1,349 on 2 posts or fewer, 41 on the drop
  list incl. twitter 11,977 and Facebook 1,587), 42 kept (23 places, 19
  unsorted). Unsorted, for Neil: clayton, gif, Halloween, HolyJubilE3,
  hprodeo, KyrgiosTsitsipas, lobo, Narable, Nature, NewYearsEve, picasso,
  retro, SINNEAD, Social Media, themac, THESLIDER, trex, Vault Artist Studios,
  Video. **Next:** Neil sorts those (subject name / place / drop) in
  STRUCTURE.md + SUBJECTS; then release + apply on live.
- **12 Nov, 50 variant names added** to SUBJECTS (and STRUCTURE.md) from live
  tags on 1-2 posts (adfringe, AnimalCros, Middesbrough, ponydanceco…).
  Re-run on live: 185 tags merge (1,324 links), 1,340 deleted, 42 kept.
  Left for Neil, not added (too broad as hashtags): Canon, Nikon, Tees, theme,
  coloursofnature, ponies, go busters.
  **From is safe:** every post tagged twitter (11,977), Facebook (1,587) or
  nikeplus (91) has `nop_indieweb_platform` on live. nikeplus posts are tweets,
  so they'll show as From: Twitter; "Nike+" itself isn't kept anywhere.

- **12 Nov:** the 7 Nov work from the other Mac (0.11.0 categories retired
  except Work, #hashtag → tag, 0.12.0 Match kind) is merged into `develop` on
  top of 0.10.2. Version is 0.12.0, minimum WordPress stays 7.1. Local `main`
  matches GitHub (live) again; the old local main is kept as branch
  `backup/mac-main-2026-11-08`; `wip/structure` is now inside develop.
  Pushing develop puts all of it on dev: categories aren't removed from dev's
  data until `bin/retire-categories-except-work.php apply` runs there, and the
  hashtag rule tags any post saved on dev.

- **Earlier (11 Nov): 0.10.2 is live: Logbook performance and the audit
  fixes.** Live after the release: `/`, `/logbook/`, `?tag=belfast`,
  `?kind=note` all 200 in about 0.5 s. Timed on dev 11 Nov: `/logbook/`,
  `?tag=belfast`, `?kind=note`, `?tag=belfast+film` each 1.1 to 1.3 s on a
  first view after a cache purge, 0.27 s repeated. Orange Peel's tile crops
  regenerated on dev the same day; `bin/refresh-dev.sh` now does this itself
  after each refresh when dev runs Orange Peel (adds about 25 minutes).
  Next: (a) 85 KB of inline styles on the Logbook; (b) the "Open, your
  call" list in the audit section. The server checkout has two untracked
  files, `assets/css/nop-blocks-shared.min.css` and
  `nop-indieweb-browse.min.css` (not ours; left alone).
  Background: was first ?tag view 93 s on dev, because `Wall_Filters::toggle()` ran one
  count WP_Query per tag pill (1,609 tags). Now `Wall_Filters::counts()` gets
  every pill's count for a view in ONE grouped SQL query (the wall's post IDs →
  COUNT GROUP BY term slug), cached in a transient like count(). Local timings
  (Studio, cold cache): ?tag=belfast 16.9 s → 0.7 s, ?kind=note 8.9 s → 1.6 s,
  ?tag=belfast+film 20.5 s → 0.5 s; pill counts/empty states identical.
  Not trimming the Tags drawer
  (360 KB, all tags as pills): the new tagging system in progress should
  replace it (Neil, 10 Nov).

- Work on `develop`. Pushing it deploys to dev.neilorangepeel.com (subsite 28,
  live is 6). `main` is live; going live = the wp-deploy skill.
- On dev but not live: nothing.
- Live version: 0.10.2 (released 11 Nov).
- Dev has live's content (copied 9 Nov with `bin/refresh-dev.sh`; refresh any
  time: `ssh neil.rocks 'bash -s' < bin/refresh-dev.sh`).
- Dev runs the **Orange Peel** theme (switched 9 Nov), not `nop-dev`.
  refresh-dev.sh keeps whatever theme dev has. Back to nop on dev: set
  dev's `template`/`stylesheet` options to `nop-dev`, then delete the
  `alloptions` cache.
- On `develop`, not yet on main: deploys stop on a failed step (`set -e`);
  minimum WordPress lowered to 7.1. The live deploy and the dev deploy both
  read their workflow from `main`, so the `set -e` fix takes effect at the next release.
- Unmerged branches kept for you to decide: `claude/activitypub-indieweb-integration-nvvnQ`
  (local), and on GitHub `claude/hashtag-inline-mastodon-bsky-jkoo4k`,
  `park/look-filter`, `wip/structure`.

## Audit (10 Nov 2026): core first, DRY, performance, accessibility, UX

PHPUnit (58) and PHPStan clean before and after. Fixed (pushed to
`develop` 10 Nov, on dev; CI + Deploy green):
- **Six fewer queries on every page view.** Four finished one-time
  migrations each checked a "done" flag that was not autoloaded (a query
  apiece per request), as did the Logbook rewrite flag and the wall counts
  version. One autoloaded flag, `nop_indieweb_migrations_done`, now stands in
  front of the migrations, and the other two are autoloaded
  (`wp_set_options_autoload()`). Measured locally: 6 queries → 0. The first
  request after a deploy runs the old checks once more, then never again.
- **Maps load with their own page.** A check-in's or exercise's map was
  `loading="lazy"` everywhere, including its own page where it is the main
  picture. `nop_indieweb_map_loading()`: eager there, lazy in the overlay,
  lists and the photo strip.
- **uninstall.php** removes the eight options it used to leave behind.
- **Wall counts are stored for the plain views only** (`Wall_Filters::kept()`):
  no search, and either no tag (any kinds) or one real tag with at most one
  kind. Two or more tags, or a made-up tag, are counted afresh (about 0.5 s
  locally) and write nothing, so the address can no longer fill the options
  table.

Open, your call:
- **The four migrations can simply be deleted** once you are sure every copy
  (live, dev, both Macs) has run them: about 75 lines.
- **Patterns:** `Pattern_Registrar` builds ten patterns from PHP strings on
  every request (613 lines). `register_block_pattern()` takes a `filePath`
  since 6.5, which loads the content only when it is used.
- **Template contents** sit in one ~145 KB transient read on every request
  to save 34 small file reads; with no object cache the files may be quicker.
  Measure on the server before changing.

Left by design: `permission_callback => '__return_true'` on the 14 routes
that authenticate themselves; unprepared `$wpdb` calls have no variables in
them; `posts_per_page => -1` only in migrations and the cached counts.

## State (6 Nov 2026)

- Version 0.10.1, pushed and deployed 6 Nov (CI + Deploy green; live serves
  the Safari filter fix). The only local-only commit is this notes update.
- Mastodon account: `https://mastodon.social/@neilorangepeel`.

## Changed

- **14 Nov 2026:** subjects (hashtag rule, merge script, 50 variant names,
  live dry run) and photos (shrink before upload, EXIF kept as data, location
  private, originals deleted, files stripped, colour profile restored, Bluesky
  2048px). Details in "Where we are".
- **12 Nov 2026:** Logbook pill counts leave out match takes (`Wall_Filters::args()`
  adds `Logbook::not_a_take()`), so a filter's count matches the wall, which
  already hid them. Gap from the 7 Nov Match work, found while merging.
- **11 Nov 2026:** released 0.10.2 to live (develop merged into main):
  Logbook pill counts in one query, wall counts stored for plain views only,
  six fewer option queries, eager maps, uninstall, minimum WordPress 7.1,
  deploy `set -e`. Checked on dev by Neil first.
- **11 Nov 2026:** `bin/refresh-dev.sh` regenerates Orange Peel's tile crops
  at the end when dev runs Orange Peel: live's media records don't list them,
  so each refresh loses them. Not run yet since the change.
- **10 Nov 2026:** audit (core first, DRY, performance, accessibility, UX),
  see the audit section; and Logbook pill counts in one grouped query
  (`Wall_Filters::counts()`). Pushed to `develop`, deployed to dev, dev's
  Logbook returns 200. Not live.
- **9 Nov 2026:** dev switched to Orange Peel. `bin/refresh-dev.sh` keeps
  dev's current theme (only maps live's nop Site Editor changes when dev
  runs nop-dev) and clears dev's options cache at the end. A plain
  `wp cache flush` left stale options twice today.
- **9 Nov 2026:** deploy scripts get `set -e`, so a failed `cd`/`git pull`
  turns the run red. Minimum WordPress 7.2 → 7.1: the Icon API and bindings
  are core from 7.1; only the Icon block's `icon` binding needs 7.2 and is
  ignored before then. Deleted 5 merged local branches.
- **9 Nov 2026:** `bin/refresh-dev.sh` copies live (6) onto dev (28): core
  tables only, media hard-linked, addresses rewritten, dev keeps its own
  plugins/theme, title "DEV — Neil Orange Peel", noindex, syndication
  credentials stripped. Ran once: 18,000 posts on both, dev can't syndicate.
- **9 Nov 2026:** dev.neilorangepeel.com is live as subsite 28: parked domain
  in SiteGround (wildcard cert covers it), `NOP_INDIEWEB_LIVE_HOST` in the
  server wp-config (backup `~/wp-config.php.bak-20261109`), `plugins/nop-indieweb-dev`
  and `themes/nop-dev` on `develop`, active on dev only, noindex. Checked: dev
  can't syndicate (flag false), live can (true), both return 200.
- **9 Nov 2026:** dev environment groundwork. New `nop_indieweb_is_production()`
  (`includes/utils/functions.php`): when wp-config defines
  `NOP_INDIEWEB_LIVE_HOST`, only that host syndicates, sends webmentions or
  pings the hub. Unset = every site is live, so the deploy changes nothing on
  live until the constant is added. Syndication attempts off-production are
  journalled as "Skipped — this is not the live site". Local Studio wp-config
  now defines it. Added `deploy-dev.yml` (develop → `plugins/nop-indieweb-dev`)
  and the `develop` branch. Test: `tests/php/IsProductionTest.php`.
- **7 Nov 2026:** short names (Neil: always use a team's short name where one
  exists). API-Football's fixtures have no short-name field, so: a per-match
  `nop_indieweb_match_home_short` / `_away_short` meta wins (editor: Custom
  fields panel, or `wp post meta update`), else `Match_Clock::SHORT_NAMES`
  (now also Palace, MK Dons) via `nop_indieweb_match_short_names`, else the rule
  (leading AFC/FC and trailing club words dropped: "AFC Bournemouth" →
  "Bournemouth"). Tested a long name ("Peterborough", 10–2) on the scorecard:
  fits edge to edge on desktop and phone.

- **7 Nov 2026:** Entry_Fields `match_home_short` / `match_away_short` /
  `match_home_goals` / `match_away_goals` for the theme's scorecard (replacing
  `match_line`).

- **7 Nov 2026:** scoreboard as one line: `Match_Clock::short_name()` (tested;
  "Middlesbrough" → "Boro", club suffixes dropped, a few listed names; filter
  `nop_indieweb_match_short_names`) and Entry_Fields `match_line` ("Wrexham 1 2
  Boro", "Wrexham v Boro" before a score). Removed the five-column fields
  (`match_board_score`, `match_home_name`/`away_name`, `match_home_goals`/
  `away_goals`, `match_score_sep`).

- **7 Nov 2026:** match page polish (Neil said yes to all): the timeline hides a
  take's typed minute/score (`Match_Clock::strip_typed_lead()`, tested; social
  copies keep them) and shows the full-time take as just "Full time: <result>."
  (no link to itself); goals carry the running score under the minute and are
  bold, other events (cards, subs, VAR) quieter caps; goal text no longer
  repeats the score. `match_status_line` now also holds the ground and "KO
  19:45" (the theme's facts list is gone), `match_kicker` uses "Wed 4 Nov".

- **7 Nov 2026:** Entry_Fields `match_score_sep`: "v" before a score, empty
  after (the theme draws a rule in that cell) for the five-column score line.

- **7 Nov 2026:** scorers set newspaper-style ("T. Conway 33, H. Hackney 71",
  "57 pen", "90+3 og"); new Entry_Fields `match_kicker` ("English Championship ·
  Wednesday 4 November") and `match_status_line` ("Full time · Half-time 0–1")
  for the theme's programme-style scoreboard.

- **7 Nov 2026:** timeline: automated rows (events and the full-time take,
  marked `is-automated` by its `nop_indieweb_match_ft_take` id) are bold
  instead of italic, Neil's call; the takes stay regular.

- **7 Nov 2026:** Entry_Fields `match_home_goals` / `match_away_goals` for the
  theme's scoreboard rows; the timeline's minute aligns to the first line
  (`align-items: baseline`) and its first row has no rule.

- **7 Nov 2026:** match data moved from openfootball to API-Football, one
  source (Neil's call: openfootball has no events, lags on results and has no
  cups). `Match_Day::api()` / `fixture_on()` / `sync()` (the fixture-by-id call
  includes the events, so one request a sync, at most once a minute, on every
  take and at full time); `Match_Events` (pure, tested in
  `tests/php/MatchEventsTest.php`) normalises the events and gives the running
  score and scorers. New meta: `match_fixture_id`, `match_venue`,
  `match_ht_score`, `match_events`. The timeline shows events in italics (goals
  bold); the theme's scoreboard reads the new fields. Built against a
  hand-made sample in the API's documented shape; not yet run against the real
  API (no key yet). Removed `Match_Clock::season()` and `team_name()`.

- **7 Nov 2026:** 0.12.0 adds the Match kind, data side only (ROADMAP "Match
  kind"; decided with Neil: openfootball fixtures, minute from the clock, score
  from the takes, API-Football as a later optional add-on). Code in
  `includes/football/` (pure clock and text parsing in `class-match-clock.php`,
  tested in `tests/php/MatchClockTest.php`; hooks in `class-match-day.php`),
  meta in the registry, `wp nop-indieweb match fixture|start`. Smoke-tested
  locally on Wrexham v Boro (4 Nov): match post created, takes stamped
  (pre-match, 26, HT, 88), score taken from "88' 1-1", nothing syndicated; test
  posts deleted. Neil decided: only #UTB notes become takes; others are left
  alone. Retested.
- **7 Nov 2026:** the match social thread. The match post now syndicates (opener
  text written at creation, editable) and each take replies to the previous one:
  `Syndicator_Base::thread_parent_url()` walks `Match_Day::thread_before()`
  (5 earlier takes, then the match post), sends a parent still waiting for its
  first attempt, skips failed ones. Bluesky threads through `build_reply_ref()`,
  Mastodon uses the stored status id. Tested locally with fake URLs only.
  Tumblr (if switched on) would still get takes as separate posts.
- **7 Nov 2026:** full-time take: the full-time job (kick-off + 3h) posts a note
  as the last take ("Full time: … Every take from the match: <link> #UTB"),
  once per match (`nop_indieweb_match_ft_take`), skipped for matches over a day
  old. Bluesky now facets bare URLs in the body (`build_url_facets()`), which
  also fixes links in ordinary notes. Tested locally on today's fixture.
- **7 Nov 2026:** match page parts: `blocks/match-timeline` (SSR, structure CSS
  only; the theme styles the minute), Entry_Fields `match_*` plus `detail` and
  `subtitle` for matches, `Match_Day::takes()`, kind icon `kind-match.svg`
  (Phosphor soccer-ball), `match` in the Logbook kinds, takes left out of the
  Logbook main query (`Logbook::not_a_take()`). Tile, overlay and page are in
  Orange Peel.

- **7 Nov 2026:** 0.11.0 retires categories except Work (step 2 of the theme's
  STRUCTURE.md): no kind→category defaults, services and `/post` stop filing
  categories, settings lose the Category fields, old `/category/<slug>/`
  addresses redirect. Local data cleaned with
  `bin/retire-categories-except-work.php apply` (15 categories, 2,033 links;
  backup `~/Studio/_backups/neilorangepeel-before-retire-categories-2026-11-07.sql`).
  Deleted the finished `bin/migrate-topics.php` and `bin/retire-categories.php`.
- **6 Nov 2026:** deleted merged branches (local + GitHub): feat/entry-fields,
  feat/flight-arcs, overlay-redesign, refactor/plugin-decomposition,
  claude/nop-indieweb-rsvp-post-type-*, claude/post-location-refresh-*,
  experiment/halftone-fixed-shadows, feature/interactivity-browsing,
  pre-post-review. Only the unmerged hashtag branch remains.
- **6 Nov 2026:** `assets/js/browse.js` `outsideFilters` ignores clicks on
  elements no longer in the page. In Safari, tapping a Logbook filter chip
  swapped the wall and left the filter drawer unable to reopen. Confirmed fixed
  in Safari by Neil.
- **6 Nov 2026:** ROADMAP.md gained "WordPress tags as hashtags on Mastodon and
  Bluesky". The June branch `claude/hashtag-inline-mastodon-bsky-jkoo4k` is
  stale and conflicts, so it's recorded as a prototype rather than merged.
  `#nobridge` isn't needed: no Bridgy Fed copy of the Mastodon account exists
  on Bluesky.

## Next

- See RESUME HERE (16 Nov) at the top: SiteGround settings on dev, the
  unsorted tags, the existing-photos script; then release 0.12.0 (wp-deploy)
  and run `bin/merge-subjects.php` (dry run, then apply) on live.
- **Match kind, next steps:** (1) Neil is getting an API-Football key: add
  `define( 'NOP_API_FOOTBALL_KEY', '…' );` to wp-config.php (local, then live),
  then `wp nop-indieweb match start --date=2026-11-04` (or another past Boro
  game) to test against real data: check the team id lookup, events, subs'
  player/assist order and which team an own goal is filed under (assumed: the
  player's own team, so it counts for the other side). Check the free plan
  covers the 2026 season. (2) Watch the first real match thread on live (every
  platform is off locally).

- **0.11.0 and 0.12.0 are on `develop`** (merged 12 Nov with 0.10.2), not on
  main/live. Release only when Neil says go, and not before `Kind\Hashtags`
  is reworked (below) or switched off for the release. Look work: branch
  `park/look-filter`.
- **Live, when Neil says go:** release 0.11.0/0.12.0, then on the server
  `wp eval-file …/bin/retire-categories-except-work.php` (dry run, show Neil the
  counts) and only then `… apply`. Back up the live DB first. **Do not deploy
  `Kind\Hashtags` or run `bin/hashtags-to-tags.php` on live as built**: it turns
  every hashtag into a tag (thousands from the 11,977 imported tweets). Rework
  it first (next item).
- **Next: rework `Kind\Hashtags`** so a hashtag files a post only when it is one
  of a subject's names (the subject table in the theme's STRUCTURE.md: `#UTB` →
  Boro); any other hashtag stays a word. Then a merge script for the subject table
  (dry run against live counts first). The theme's STRUCTURE.md has the new
  steps (built from the live content on 7 Nov; the old Look work is parked on
  `park/look-filter`).

## Open questions


- Delete the stale hashtag branch once the roadmap entry is settled?

## Club colours (12 Dec)
`nop_indieweb_match_home_colours` / `_away_colours`: "#main #second" from ESPN team.color/alternateColor, saved on create and every sync (force-sync backfills: `Match_Day::sync( $id, true )`). The theme maps them to palette presets for the scoreboard dots. On live: backfill existing match posts after deploy.
- **Key moments (12 Dec):** match-timeline `keyMoments` attribute: goals and cards only, one wrapping line (minute, mark, player), no takes; ol.is-key.
- **Streams (12 Dec):** match-timeline `show`: all | takes | events (one stream alone; class is-takes/is-events).
