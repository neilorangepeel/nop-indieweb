=== NOP IndieWeb ===
Contributors: neilorangepeel
Tags: indieweb, micropub, webmention, indieauth, posse
Requires at least: 7.1
Tested up to: 7.2
Requires PHP: 8.0
Stable tag: 0.14.0
License: GPL-2.0-or-later
License URI: https://www.gnu.org/licenses/gpl-2.0.html

IndieWeb toolkit for WordPress: Micropub endpoint, IndieAuth server, Webmentions, post kinds, and POSSE syndication to Mastodon, Bluesky and Pixelfed.

== Description ==

NOP IndieWeb turns a WordPress site into a full IndieWeb citizen. It owns your content on your own domain and (optionally) syndicates it out to the social web — the POSSE pattern (Publish on your Own Site, Syndicate Elsewhere).

**Core features**

* **Micropub endpoint** — publish from any Micropub client (Quill, iA Writer, OwnYourSwarm, etc.).
* **IndieAuth server** — sign in to Micropub clients with your own domain; manage authorized apps and revoke tokens from the settings screen.
* **Webmentions** — send and receive Webmentions; a unified "Responses" block shows likes, reposts and replies as a facepile plus threaded conversation, alongside native WordPress comments.
* **Post kinds** — notes, replies, likes, reposts, bookmarks, quotes, videos, RSVPs, checkins, and film-diary "watch" entries, each with its own template and microformats2 markup.
* **POSSE syndication** — automatically cross-post to Mastodon, Bluesky and Pixelfed on publish, recording the syndication link back on the post.
* **Inbound import** — pull your own posts back from Mastodon, Bluesky, Pixelfed and Letterboxd on a schedule.
* **Check-in enrichment** — Swarm/Foursquare check-ins gain venue categories, a static map image, and a weather snapshot.
* **Block bindings** — bind venue, weather and syndication metadata to core blocks in the editor, with microformats2 classes injected at render time. The `nop-indieweb/post-meta` source also answers ready-to-read fields (a check-in's visit label, a run's summary, an RSVP's answer, a post's number), so a theme designs with core blocks and never formats data itself.
* **The Logbook** — the day-to-day kinds at one address, /logbook/ (and /logbook/), with a plain template a theme can replace by slug. Filters: `nop_indieweb_logbook_kinds`, `nop_indieweb_logbook_per_page`, `nop_indieweb_kind_sections`.
* **Entries open over their wall** — on the Logbook and a kind's archive, a post opens in an overlay (the Entry template, per kind: `entry-{kind}`, then `entry`) and Previous, Next and Close step through the wall, in any block theme. Filters and pages swap in place. A theme adds walls with `nop_indieweb_is_wall`, styles the overlay through `--nop-scrim` and `--nop-entry-*`, and loads its own CSS on `nop_indieweb_browse_enqueue`.

All microformats markup is injected at render time and stored nothing extra in your database; deactivating the plugin removes it cleanly.

== External services ==

This plugin connects to a number of third-party services. Each is optional and only contacted when you enable and configure the corresponding feature. No data is sent to any of them unless you opt in by entering credentials or enabling a feature.

**Mastodon (and Mastodon-compatible instances)**
Used to syndicate your posts to, and import your posts from, your Mastodon account. When enabled, the post content, media, and a link back to your site are sent to the instance URL you configure, authenticated with the access token you provide. Also used, unauthenticated, to fetch your public posts during import.
Terms vary by instance; see your instance's own policy. Example: https://mastodon.social/terms and https://mastodon.social/privacy-policy

**Bluesky (AT Protocol)**
Used to syndicate to and import from your Bluesky account via bsky.social / public.api.bsky.app. Post content, media, and a link back are sent when syndicating, authenticated with the app password you provide.
Terms: https://bsky.social/about/support/tos — Privacy: https://bsky.social/about/support/privacy-policy

**Pixelfed**
Used to syndicate to and import from your Pixelfed account. Behaves like Mastodon (same API). Data is sent to the instance URL you configure.
Terms vary by instance; see your instance's policy.

**Letterboxd**
Used to import your public film diary as posts, by fetching your public RSS feed at letterboxd.com. Only your username is sent (as part of the feed URL). No authentication.
Terms: https://letterboxd.com/terms-of-use/ — Privacy: https://letterboxd.com/privacy-policy/

**Foursquare / Swarm (OwnYourSwarm + Foursquare Places API)**
Check-ins arrive via the Micropub endpoint from OwnYourSwarm. If you supply a Foursquare API key, the plugin looks up each venue's categories at the Foursquare Places API. The venue ID is sent.
Terms: https://foursquare.com/legal/terms — Privacy: https://foursquare.com/legal/privacy

**Geoapify Static Maps**
If you supply a Geoapify API key, the plugin fetches a static map image for each check-in's coordinates from maps.geoapify.com and caches it locally. The latitude/longitude and your API key are sent.
Terms: https://www.geoapify.com/terms-and-conditions/ — Privacy: https://www.geoapify.com/privacy-policy/

**Pirate Weather**
If you supply a Pirate Weather API key, the plugin fetches the weather at each check-in's coordinates and time from pirateweather.net. The latitude/longitude, timestamp and your API key are sent.
Terms/Privacy: https://pirateweather.net/

**TMDB (The Movie Database)**
If you supply a TMDB API key, the in-editor film lookup for "watch" posts queries api.themoviedb.org for titles and poster images. Your search query and API key are sent.
Terms: https://www.themoviedb.org/terms-of-use — Privacy: https://www.themoviedb.org/privacy-policy

**Webmention recipients and Bridgy**
When you publish a post that links to other sites, the plugin discovers and sends Webmentions to those sites (the target URLs you linked to). If you use https://brid.gy, it relays reactions from Mastodon/Bluesky back to your site as Webmentions.
Bridgy: https://brid.gy/about

== Installation ==

1. Upload the plugin to `wp-content/plugins/nop-indieweb` (or install via the Plugins screen) and activate it.
2. Go to **Settings → IndieWeb**.
3. Work through the Quick Setup guide on the Overview tab: connect a Micropub client, enable the networks you want, and add any optional API keys.
4. Add the IndieWeb blocks (Responses, Like, Post Footer, Check-in Map, etc.) to your templates, or use the bundled block patterns.

== Frequently Asked Questions ==

= Do I need any of the third-party API keys? =
No. Everything that needs a key (maps, weather, venue categories, film lookups) is optional and degrades gracefully when the key is absent. The core Micropub, IndieAuth and Webmention features need no external keys.

= Does it work with a block theme? =
Yes. It ships block templates for each post kind and registers its blocks for Full Site Editing. It also works with classic themes that render post content and comments.

= Where are my syndication credentials stored? =
In the plugin's settings option, which is stored with autoloading disabled so the credentials are not loaded into memory on every request.

== Changelog ==

= 0.14.0 =
* Syndication follows the post's kind when it doesn't pick platforms: bookmarks, quotes, watches, likes, listens, collection items, exercise and reposts stay on the site; checkins go out only with a photo. Skips are recorded on the post. /post and the editor sidebar pre-tick from the same defaults.
* Replies go only where they thread under their target (Mastodon, Bluesky); Tumblr no longer takes replies.
* AI crawler setting blocks training crawlers only; agents fetching a page for a person are let in.

= 0.13.2 =
* /post: the next-match ticker is flat and full-width under the kind strip, paper on black, crawls at the masthead ticker's speed and can be dragged or flicked like it (one shared crawl).

= 0.13.1 =
* /post: off match day, the Match screen shows the next match as a teletext ticker (Bedstead, a public-domain teletext face; black and white; still for reduced motion).

= 0.13.0 =
* Match data from ESPN's public feed (no key) instead of API-Football: fixture, score, half-time score, venue, events, line-ups, club colours and short names. `wp nop-indieweb match gather <id> [--apply]` makes takes of notes posted around a match.
* /post: a Match kind with its own screen. On match day, Start match creates the match post; every take posted there is a note tied to the match by id and minute (kept through the offline queue), with #UTB added. Live score, minute and latest events, refreshed each minute; the next game otherwise. `GET`/`POST nop-indieweb/v1/match[/start]`.
* Match blocks: the timeline as a live-text table (takes, events, half-time and full-time rows, key-moments and takes-only variants) and line-ups on a formation pitch; match fields for a newspaper scoreboard (kicker, dateline, scorers, scoreline).
* Hashtags file a post only under a subject (#UTB adds Boro). Categories retired except Work (0.11.0).
* Camera kind and `nop_camera` taxonomy (from EXIF), From filter (`nop_from`), Years pills on the Logbook, Photos block stack layout, photos shrunk to 2560px on the phone with EXIF kept as data and no location in public files.

= 0.12.0 =
* New Match kind for following a Boro game live. A note with #UTB posted within an hour of kick-off creates the match post from API-Football's fixture (key in the `NOP_API_FOOTBALL_KEY` constant; with no key nothing starts). Every #UTB note posted until 150 minutes after kick-off becomes a take (notes without it are left alone): linked to the match (`nop_indieweb_match_id`) and stamped with the minute (`nop_indieweb_match_minute`, from the clock unless the take starts with one, e.g. "67'"). Each take syncs the match from API-Football (score, half-time score, venue, and the goals, cards, subs, penalties and VAR, stored on the match post); a take that starts with a score ("2-1", home first) sets it when the API has none. A job three hours after kick-off syncs once more and marks the match finished.
* Filters: `nop_indieweb_match_team`, `nop_indieweb_match_team_id`, `nop_indieweb_match_api_key`, `nop_indieweb_match_hashtag`.
* The Match Timeline merges the automated events (goals bold with the running score under the minute, cards, subs and VAR in quieter capitals; a take's typed minute and score are hidden there, and the full-time take reads just the result) with the takes by minute, and the scoreboard fields give each side's scorers ("T. Conway 33′ · H. Hackney 71′"), the half-time score and the venue. `wp nop-indieweb match sync <id>` refreshes a match from the API.
* New `wp nop-indieweb match fixture|start [--date=]` to look up a fixture or start a match by hand.
* A match goes out as one thread on Bluesky and Mastodon: the match post opens it ("Watford v Middlesbrough, English Championship, kick-off 3pm. Thoughts as it happens in the replies. #UTB") and each take replies to the previous one. A take whose parent hasn't gone out yet sends it first; one that failed is passed over, so the thread never breaks.
* At full time the plugin posts a closing take that ends the thread: "Full time: Watford 1–2 Middlesbrough. Every take from the match: <link> #UTB" (once per match, only for a match in the last day).
* Match pages: new Match Timeline block (a match's takes, oldest first, each minute linking to its take); fields for the score line, result, kick-off and take count (the tile's detail reads "1–2 · Full time"); the soccer-ball kind icon; an "Entry: match" template name; `match` joins the Logbook kinds, and takes stay off the Logbook wall.
* Bluesky: bare web addresses in a post's text are now real links (Bluesky doesn't link them itself).

= 0.11.0 =
* Categories are retired except Work: posts no longer get a topic category from their kind, the services and the /post composer stop filing posts under categories, and the settings lose their Category fields. A lone default category is removed once a post has its kind.
* Old /category/<slug>/ addresses redirect: photo and film sections to their kind's archive, check-in travel to /kind/checkin/, everything else to the Logbook (filter `nop_indieweb_retired_category_redirects`).
* New `bin/retire-categories-except-work.php` removes the old categories from posts (dry run unless given `apply`).
* A #hashtag typed in a post becomes its tag when the post is saved, however it was made (tags are only added; #boro joins an existing BORO). `bin/hashtags-to-tags.php` does the same for existing posts (dry run unless given `apply`).

= 0.10.2 =
* Logbook: the count on every filter pill comes from one query per view instead of one per pill (a first tag view took over a minute with 1,600 tags).
* Logbook: counts are stored for the plain views only (no search; no tag, or one real tag with at most one kind), so an address can't write rows to the options table.
* Six fewer database queries on every page view: the finished one-time migrations sit behind one autoloaded flag.
* A check-in's or exercise's map loads with its own page instead of lazily.
* Uninstall removes every option the plugin wrote.
* Requires WordPress 7.1 (was 7.2).

= 0.10.1 =
* Logbook: a count for searched words is no longer cached, so a visitor's search can't write rows to the options table.
* Version bump so browsers pick up the block styles and scripts changed since 0.10.0.

= 0.10.0 =
* A story's video is its own player (Photos block): it starts muted and looping (with sound once the reader turns it on, for the visit; with reduced motion it waits), pauses on a tap or while a press is held, shows and seeks its time on a line across the top, and answers K or Space, M, J and L in the overlay.
* Browse: a Details in an entry marked `data-nop-sheet` is a sheet over it (Escape closes it before the entry, and the entry's video waits while it is open); the overlay closes only on a click that begins outside it; the filter drawer closes on a click, not a press, so a tile opens with one click.
* The reply form asks for a name only when a reply is sent without one, says "Be the first to reply…" with no replies yet, keeps who is replying and the other places to reply (as core's Social Icons, Pixelfed's from Simple Icons) on one line, and stays open in full once used.
* Fixed: a guest's reply without an email was refused while the form said it was posted (the email-optional handling loaded only where a block rendered, never on wp-comments-post.php); a refused reply now shows the reason, and a held one without an email says it is awaiting approval.
* Fixed: "Show 1 new response" offered a like already shown (the response count dropped webmentions on the page but not in the REST check).
* Replies: a reply to a reply nests under the conversation it belongs to, one level deep, however it came (a reply to a site comment was put back in the main list). A webmention reply files under the reply it answers, found from its `u-in-reply-to` (that reply's address, or a `#comment-` link to it); replies polled from Mastodon, Pixelfed and Bluesky follow their thread, and ones stored before are filed on the next poll. When, where and Reply follow the words, so a theme can run the name into them. A story names its source (Bluesky, Instagram) from `source_url`. Block scripts and styles carry the plugin's version.
* For themes: entry fields in the `nop-indieweb/post-meta` binding source, formatted for reading (site date format, translatable words), with editor previews.
* `display_title` names a post for display (a check-in by its venue, a like by the thing liked, an untitled note by its opening words); `permalink` gives a button the post's address. `reply_count` and `replies_label` ("2 replies", "No replies") count replies as the Replies block lists them, webmentions included. Exercise distance reads to two decimals ("3.02 km").
* The Logbook moves into the plugin: which kinds count, its address and canonical, the /logbook/ redirect, and a plain `category-logbook` template.
* The entry overlay moves into the plugin (Browse): any block theme opens Logbook entries over the wall, with a plain `entry` template a theme overrides by slug.
* One icon family: the like button and post footer draw Phosphor icons (the heart fills when liked); the Like kind's icon is a thumbs-up and Listen's is headphones.
* Neutral defaults follow the theme: greys are the text colour thinned and paper and ink are the palette's base and contrast, so blocks sit right on dark and coloured sections. The dark-scheme fallback, which greyed text on light themes when the visitor's system was dark, is gone.

= 0.9.24 =
* Cleaner syndication for every kind. Notes, articles, workouts, check-ins, photos, videos, stories, watches and listens go out as text plus the bare permalink with no link card; responses keep a card of the cited page and flight check-ins keep their arc map. Bluesky links back with the bare URL on every post. Workouts lead with distance, time and elevation, articles carry their excerpt, and the site-icon portrait is no longer used as a card/Open Graph fallback. Filter `nop_indieweb_quiet_post` restores cards.
* A post whose photos or video fail to upload is retried instead of being sent text-only; the final attempt sends the text.

= 0.9.23 =
* The /post composer sends one id per composed post (kept across "Try again" and offline-queue replays) and Micropub returns the existing post for a repeated id, so a response lost after the post was created can no longer publish and syndicate it twice.

= 0.9.22 =
* Fixes duplicate posts on Mastodon and Tumblr: the per-target and per-post locks used `add_option()`, which is not atomic (it succeeds whenever the stored value differs), so racing runs both posted and overwrote each other's syndication URLs. Both now use an atomic `INSERT IGNORE` lock. Mastodon and Pixelfed statuses also carry an `Idempotency-Key`.

= 0.9.21 =
* Merges the Interactivity API work (shared like store, in-place replies) with the cached engagement totals and compact post-footer readout. Totals on the full footer come from the cached `Engagement_Counts`; the like pill is seeded from the shared store.

= 0.9.19 =
* Interactivity API: the like button and post footer share one `nop-indieweb/likes` store, so a post's heart on a tile and its footer pill update together; imported likes now count everywhere, including after a like. Replaces the classic like-action script.
* Interactivity API: the reply form posts in place (errors and "awaiting moderation" shown in the form), threads a reply from any Reply link without moving the form (comment-reply.js is no longer loaded), and offers "Show N new responses" when replies arrive while the post is open. The `/like` GET response gains a `responses` count for this.
* The like button, post footer, replies and reply form now support client-side navigation, so themes can swap them in without full page loads.

= 0.9.6 =
* Fix: likes no longer break on long-cached pages. The like button stops sending a REST nonce (the /like route is public, and a nonce baked into page-cached HTML expires and then 403s every like) and error responses now roll the optimistic count back instead of sticking.
* Accessibility: liking no longer disables the focused button — the lock is a class, so keyboard and screen-reader focus survives the interaction.
* Security hardening: Micropub update requests can only set post-status to publish, draft or private; unknown statuses are ignored instead of written raw.
* i18n: the IndieAuth consent screen's permission labels are now translatable.

= 0.9.5 =
* Security hardening: PKCE is now mandatory for IndieAuth. The authorization endpoint refuses to issue a code unless the request carries an S256 code_challenge, and the token endpoint always requires and verifies a matching code_verifier — closing the downgrade path where a client that omitted PKCE received an unprotected code. Modern Micropub clients already use PKCE and are unaffected.
* Tests: added unit coverage for the outbound-fetch SSRF gate, asserting loopback, RFC 1918, the 0.0.0.0/8 range and the 169.254.169.254 cloud-metadata address are all refused while genuine public addresses pass. The Lighthouse checker for /post now enforces regression floors (accessibility and best-practices at 100) and exits non-zero when a category drops below its floor, so it can gate a deploy rather than only reporting scores.

= 0.9.4 =
* Security hardening: the importer's syndication-URL lookup now decodes stored meta with unserialize allowed_classes=false (behind an is_serialized gate), so a tampered row can never instantiate a PHP object.

= 0.9.3 =
* Quality pass: the check-in syndication lead is now translatable (matching the other kind leads); an accessible label was added to the syndication-preview character budget; and unit coverage was added for the Micropub content normaliser behind the Markdown feature.

= 0.9.2 =
* Editor: a "Syndication preview" sidebar panel shows how the post will read on each target network — the real composed text (server-side, so it matches what actually posts), the per-network character budget, and the card/thread treatment (link card, quote, in-thread reply, unfurl). Refreshes when you save.

= 0.9.1 =
* /post composer: light Markdown formatting. ⌘/Ctrl+B and ⌘/Ctrl+I wrap the selection in bold/italic; on publish it's rendered as real `<strong>`/`<em>` on the blog (Micropub `content[html]`) while Mastodon and Bluesky receive plain text, so formatting enriches the canonical post without leaking markers to the silos.

= 0.9.0 =
* Conversations now render natively on the silos. Replies to a Bluesky or Mastodon post thread in place (Bluesky `record.reply` root/parent; Mastodon `in_reply_to_id`, resolved through the instance's search); quoting a Bluesky post embeds it as a real quote card (`app.bsky.embed.record`, or `recordWithMedia` with your own media) instead of a flat link; and `@handle` mentions become real Bluesky mentions (`facet#mention` resolved to a DID). Response posts — bookmarks, likes, reposts, quotes, replies — now lead with an emoji verb (🔖 Bookmarked, ⭐ Liked, 🔁 Reposted, 💬 Quoted) and build their preview card from the *linked source* (its own title, excerpt and image) rather than your permalink; on Mastodon the target URL is unfurled so the source shows, not your own site.
* Bookmarks syndicate with a 🔖 lead line, mirroring the 📍 check-in.
* /post composer: typing in the Tags field now live-searches your existing tags and offers them as tap-to-add chips, so you complete an existing tag instead of minting a near-duplicate.
* Fixed duplicate back-fed responses. The inbound Bridgy webmention receiver and the internal social-backfeed poller now share a dedup key, so the same silo interaction is stored once instead of twice; and neither stores the site owner's own syndicated copies as replies to the post that spawned them.

= 0.5.1 =
* Bluesky link cards now fall back to the site icon (your portrait/avatar) as the card thumbnail when a post has no photo, video, featured image, or map — matching the Open Graph image fallback that Mastodon and other unfurlers already use.

= 0.5.0 =
* Categories are now curated topics with kind-aware defaults. Each post kind maps to a default topic category (photo → Photography, checkin → Places & Travel, watch/listen → Media Diet, notes and social kinds → Journal) applied only when you haven't picked a category yourself — an explicit choice always wins, and articles never get a default. New quote and video post kinds with templates and microformats (u-quotation-of). A migration script (`bin/migrate-topics.php`) converts pre-kind categories to kinds, promotes topic tags to categories, and removes provenance tags.

= 0.4.0 =
* Syndication is now asynchronous and resilient. Publishing no longer waits on remote platform APIs — each platform gets its own background job that retries automatically on failure (after 5 minutes, 30 minutes, then 2 hours). Failures surface in the editor sidebar with the actual error message and a Retry button; successful sends show a link to the syndicated copy.

= 0.3.0 =
* Redesigned the Settings → IndieWeb Overview tab: Networks, then a Reactions dashboard (likes/comments/reposts with a per-network breakdown and pending-moderation link), then a merged "Identity & Endpoints" section gathering profile URLs and all discovery endpoints (Micropub, Webmention, IndieAuth, mf2). Removed the Quick-setup checklist; onboarding now lives in each service tab.

= 0.2.9 =
* Hardening pass ahead of public release: IndieAuth/OAuth CSRF protection, internationalization of the admin UI and front-end scripts, accessibility improvements to the settings UI, and WordPress.org coding-standards compliance.
