/**
 * /post composer — app shell.
 * The NOP object (server data) + @font-face stay inline in class-posting-page.php;
 * this bundles the styles (and, next, the app script).
 */
import './style.scss';
import { ordinal, tkDur, parseShareParams } from './lib';

( function () {
	'use strict';

	var NOP = window.NOP || {};

	// Translations arrive inline from PHP (NOP.l10n: English source → translated;
	// see Posting_Page::js_strings), so they work offline with the cached shell. A
	// missing entry falls back to the English source string.
	var L10N = NOP.l10n || {};
	function __( s ) { return L10N[ s ] || s; }
	function sprintf( s ) {
		var a = arguments, i = 1;
		return s.replace( /%(?:(\d+)\$)?s/g, function ( m, n ) { return n ? a[ +n ] : a[ i++ ]; } );
	}


	// Register the service worker — installs the app shell so /post opens offline.
	if ( 'serviceWorker' in navigator ) {
		navigator.serviceWorker.register( NOP.swUrl, { scope: NOP.swScope } ).catch( function () {} );
	}

	var DRAFT_KEY    = 'nop_post_draft';
	var CHAR_LIMITS  = { bluesky: 300, mastodon: 500, pixelfed: 500 };
	var NOTE_PROMPTS = [ __( "What's happening?" ), __( 'Seen anything good?' ), __( 'A thought…' ), __( "What's on your mind?" ), __( 'Share something…' ) ];
	var notePrompt   = NOTE_PROMPTS[ Math.floor( Math.random() * NOTE_PROMPTS.length ) ];
	var restoring    = false;

	// Trailing debounce — coalesces high-frequency work (draft writes on keystroke)
	// to one call after the user pauses, keeping the typing path off localStorage.
	function debounce( fn, ms ) {
		var t;
		return function () { clearTimeout( t ); t = setTimeout( fn, ms ); };
	}

	var app = document.getElementById( 'app' );

	// ── Clock + time-of-day device ──────────────────────────────────────────────

	// Day + month names in the page's language (Intl), e.g. "Thu 8 Oct" in en-GB.
	var DATE_FMT = new Intl.DateTimeFormat( document.documentElement.lang || undefined, { weekday: 'short', day: 'numeric', month: 'short' } );

	var deviceTimeEl = document.getElementById( 'deviceTime' );
	// The masthead serial — shown in the ticker; bumped by one each time a post is
	// sent so "post another" shows the next likely id.
	var nextSerial   = NOP.nextId;

	// iOS 26 ignores theme-color and tints the status bar by SAMPLING the page (the
	// html accent on the tab, the .device-chrome band on the standalone app). It
	// samples at render time only, so a JS-driven --ink change (the OKLCH re-ink)
	// doesn't re-trigger it — on the standalone app's band, briefly dropping the band
	// from the render forces iOS to re-sample the new accent. Gated to standalone +
	// dark + real device (light re-samples; the desktop mock band must not flash).
	var deviceChrome = document.querySelector( '.device-chrome' );
	var isMockFrame  = window.matchMedia( '(min-width: 600px) and (min-height: 600px)' );
	var prefersDark  = window.matchMedia( '(prefers-color-scheme: dark)' );
	var prefersReduce = window.matchMedia( '(prefers-reduced-motion: reduce)' );
	function nudgeStatusBar() {
		// Standalone only: the band exists there (it's hidden in a Safari tab, where
		// theme-color drives the bar and updates per kind on its own).
		if ( ! deviceChrome || ! window.navigator.standalone || isMockFrame.matches || ! prefersDark.matches ) { return; }
		deviceChrome.style.display = 'none';
		requestAnimationFrame( function () { deviceChrome.style.display = 'flex'; } );
	}

	// ── Kind ink ──────────────────────────────────────────────────────────────
	// Each kind owns a hue. .app[data-type] sets --ink on .app via CSS (instant);
	// body + html sit outside .app, so mirror the kind's ink onto :root too — the
	// status-bar accent and the desktop field read it there.
	var KIND_VAR = { note: '--teal', photo: '--blue', reply: '--orange', like: '--red', bookmark: '--green', repost: '--violet', quote: '--amber', story: '--indigo', rsvp: '--magenta', match: '--charcoal' };
	var root     = document.documentElement;
	function setInk( type ) {
		root.style.setProperty( '--ink', 'var(' + ( KIND_VAR[ type ] || '--red' ) + ')' );
	}
	var lastTime = '';

	function updateClock() {
		var now  = new Date();
		var time = String( now.getHours() ).padStart( 2, '0' ) + ':' + String( now.getMinutes() ).padStart( 2, '0' );
		var date = DATE_FMT.format( now ).replace( ',', '' );
		if ( time !== lastTime ) {
			if ( deviceTimeEl ) { deviceTimeEl.textContent = time; }
			tkTime = time;   // separate ticker items: date · time
			tkDate = date;
			setTk( 'tk-time', tkTime );
			setTk( 'tk-date', tkDate );
			if ( lastPostTs ) { setTk( 'tk-last', sprintf( __( 'Last: %s' ), tkAgo( lastPostTs ) ) ); }
			refreshLight();                                            // golden/daylight/blue tick; rebuild if the set changed
			lastTime = time;
		}
	}
	// Self-rescheduling timer that aligns to minute boundaries — one wakeup/minute
	// vs the old setInterval(…,1000) that fired 60× per minute and gated 59 of them.
	// Backgrounded tabs may drift; visibilitychange below catches that up on return.
	var clockTimer = 0;
	function scheduleClock() {
		clearTimeout( clockTimer );
		var now = new Date();
		var ms  = 60000 - ( now.getSeconds() * 1000 + now.getMilliseconds() ) + 25;
		clockTimer = setTimeout( function () { updateClock(); scheduleClock(); }, ms );
	}
	updateClock();
	scheduleClock();

	// ── Metadata ticker ───────────────────────────────────────────────────────
	// One crawling line of the current moment (serial · date · place · temp · sky)
	// beside the logo. The track holds two identical sequences and animates -50%
	// for a seamless loop. Items with no datum yet are simply omitted; the time
	// updates in place each minute (setTk) so the crawl never restarts, while a
	// resolved /now rebuilds once (renderTicker).
	var tickerTrack = document.getElementById( 'tickerTrack' );
	var TK_SPEED    = 24;                          // px/sec crawl (slow, ambient)
	var TK_ID_PRE   = __( 'No.' ) + ' ';                 // spelled out — Brandon has no № glyph
	var tkTime = '', tkDate = '', tkPlace = '', tkTemp = '', tkSky = '';
	var tkSunset   = 0;                            // Unix sunset (from /now) → golden hour
	var tkSunrise  = 0;                            // Unix sunrise (from /now) → daylight / dawn
	var tkMoon     = '';                           // moon-phase name (from /now), shown at night
	var tkLightSig = '';                           // signature of the LIGHT group's item set
	var postsToday = NOP.postsToday || 0;          // server count; bumped on each post
	var lastPostTs = NOP.lastPostTs || 0;          // Unix of the last published post
	var queueCount = 0;                            // offline posts waiting to send

	// Golden hour ≈ the last hour before sunset: counts down to it, reads "now"
	// during, then falls back to the sunset time once it's passed. (Lowercase —
	// the LIGHT heading carries the caps; the values stay quiet and poetic.)
	function tkGolden() {
		if ( ! tkSunset ) { return ''; }
		var now = Math.floor( Date.now() / 1000 ), start = tkSunset - 3600;
		if ( now < start )    { return sprintf( __( 'Golden: %s' ), tkDur( start - now ) ); }
		if ( now < tkSunset ) { return __( 'Golden: now' ); }
		return sprintf( __( 'Sunset: %s' ), tkClock( tkSunset ) );
	}
	// Daylight remaining by day; the next sunrise by night — the LIGHT group's
	// anchor either side of dusk.
	function tkDaylight() {
		if ( ! tkSunset ) { return ''; }
		var now = Math.floor( Date.now() / 1000 );
		if ( tkSunrise && now >= tkSunrise && now < tkSunset ) {
			return sprintf( __( 'Daylight: %s' ), tkDur( tkSunset - now ) );
		}
		if ( tkSunrise ) {
			var sr = now >= tkSunset ? tkSunrise + 86400 : tkSunrise;   // past sunset → ~tomorrow's
			return sprintf( __( 'Sunrise: %s' ), tkClock( sr ) );
		}
		return '';
	}
	// Blue hour ≈ the ~25min after sunset (sun 4–8° below). Surfaces from an hour
	// before sunset as an upcoming time, then reads "now" through the window.
	function tkBlue() {
		if ( ! tkSunset ) { return ''; }
		var now = Math.floor( Date.now() / 1000 ), start = tkSunset + 10 * 60, end = tkSunset + 35 * 60;
		if ( now < tkSunset - 3600 || now >= end ) { return ''; }
		return now >= start ? __( 'Blue: now' ) : sprintf( __( 'Blue: %s' ), tkClock( start ) );
	}
	// Pirate Weather moonPhase (0..1) → a plain phase name. Text, not a glyph:
	// keeps the riso-icon count down and never doubles the sky item's night moon.
	function moonLabel( p ) {
		if ( p <= 0.02 || p > 0.98 ) { return __( 'new moon' ); }
		if ( p < 0.24 )  { return __( 'waxing crescent' ); }
		if ( p <= 0.26 ) { return __( 'first quarter' ); }
		if ( p < 0.49 )  { return __( 'waxing gibbous' ); }
		if ( p <= 0.51 ) { return __( 'full moon' ); }
		if ( p < 0.74 )  { return __( 'waning gibbous' ); }
		if ( p <= 0.76 ) { return __( 'last quarter' ); }
		return __( 'waning crescent' );
	}
	function tkClock( ts ) {
		var d = new Date( ts * 1000 );
		return String( d.getHours() ).padStart( 2, '0' ) + ':' + String( d.getMinutes() ).padStart( 2, '0' );
	}
	function tkAgo( ts ) {
		var s = Math.floor( Date.now() / 1000 ) - ts;
		if ( s < 90 ) { return __( 'just now' ); }
		var m = Math.round( s / 60 ); if ( m < 60 ) { return sprintf( __( '%sm ago' ), m ); }
		var h = Math.round( m / 60 ); if ( h < 24 ) { return sprintf( __( '%sh ago' ), h ); }
		var d = Math.round( h / 24 ); if ( d < 7 )  { return sprintf( __( '%sd ago' ), d ); }
		return sprintf( __( '%sw ago' ), Math.round( d / 7 ) );
	}
	function tkCadence() { return sprintf( __( '%s today' ), ordinal( postsToday + 1 ) ); }
	// Days to the next solstice/equinox — an occasional seasonal note, surfaced
	// only within a fortnight so it stays special. Approximate fixed dates.
	function tkSeason() {
		var now = new Date(), y = now.getFullYear();
		var marks = [ [ 2, 20, __( 'Spr Equinox' ) ], [ 5, 21, __( 'Sum Solstice' ) ], [ 8, 22, __( 'Aut Equinox' ) ], [ 11, 21, __( 'Win Solstice' ) ] ];
		var today = new Date( y, now.getMonth(), now.getDate() );
		for ( var i = 0; i < marks.length; i++ ) {
			var days = Math.round( ( new Date( y, marks[ i ][ 0 ], marks[ i ][ 1 ] ) - today ) / 86400000 );
			if ( days >= 0 && days <= 14 ) { return marks[ i ][ 2 ] + ': ' + ( days === 0 ? __( 'today' ) : sprintf( __( '%sd' ), days ) ); }
		}
		return '';
	}
	// ISO week number + day-of-year — quiet calendar context in the NOW group.
	function tkWeek() {
		var d = new Date(), t = new Date( Date.UTC( d.getFullYear(), d.getMonth(), d.getDate() ) );
		t.setUTCDate( t.getUTCDate() + 4 - ( t.getUTCDay() || 7 ) );   // shift to the ISO week's Thursday
		return sprintf( __( 'Wk %s' ), Math.ceil( ( ( t - new Date( Date.UTC( t.getUTCFullYear(), 0, 1 ) ) ) / 86400000 + 1 ) / 7 ) );
	}
	function tkDayOfYear() {
		var d = new Date();
		return sprintf( __( 'Day %s' ), Math.round( ( Date.UTC( d.getFullYear(), d.getMonth(), d.getDate() ) - Date.UTC( d.getFullYear(), 0, 0 ) ) / 86400000 ) );
	}
	// The LIGHT group adapts to the time of day: golden hour always (once /now has
	// resolved), daylight-left by day or the next sunrise by night, blue hour around
	// dusk, and the moon phase after dark.
	function tkLight() {
		if ( ! tkSunset ) { return []; }
		var now = Math.floor( Date.now() / 1000 );
		var out = [ { c: 'tk-golden', h: tkGolden() } ];
		var bh  = tkBlue();
		if ( bh ) { out.push( { c: 'tk-blue', h: bh } ); }
		var dl = tkDaylight();
		if ( dl ) { out.push( { c: 'tk-daylight', h: dl } ); }
		var isNight = ! ( tkSunrise && now >= tkSunrise && now < tkSunset );
		if ( isNight && tkMoon ) { out.push( { c: 'tk-moon', h: sprintf( __( 'Moon: %s' ), tkMoon ) } ); }
		return out;
	}
	// Four labelled clusters reading out of the logo: NOW (the moment) · HERE
	// (place + conditions) · LIGHT (the photographer's light) · LOG (the posting
	// record). Items with no datum yet drop out; an empty group is omitted whole.
	function tkGroups() {
		var nowG = [];
		if ( tkTime ) { nowG.push( { c: 'tk-time', h: tkTime } ); }
		if ( tkDate ) { nowG.push( { c: 'tk-date', h: tkDate } ); }
		nowG.push( { c: 'tk-week', h: tkWeek() } );
		nowG.push( { c: 'tk-doy', h: tkDayOfYear() } );
		var season = tkSeason();
		if ( season ) { nowG.push( { c: 'tk-season', h: season } ); }

		var here = [];
		if ( tkPlace ) { here.push( { c: 'tk-place', h: escHtml( tkPlace ) } ); }
		if ( tkTemp )  { here.push( { c: 'tk-temp',  h: tkTemp } ); }
		if ( tkSky )   { here.push( { c: 'tk-sky',   h: tkSky } ); }

		var log = [];
		if ( ! navigator.onLine ) { log.push( { c: 'tk-offline', h: __( 'Offline' ) } ); }
		log.push( { c: 'tk-id', h: TK_ID_PRE + nextSerial } );
		if ( queueCount > 0 ) { log.push( { c: 'tk-queue', h: sprintf( __( 'Queue: %s' ), queueCount ) } ); }
		log.push( { c: 'tk-cadence', h: tkCadence() } );
		if ( lastPostTs ) { log.push( { c: 'tk-last', h: sprintf( __( 'Last: %s' ), tkAgo( lastPostTs ) ) } ); }

		var groups = [];
		if ( nowG.length ) { groups.push( { label: __( 'NOW' ),  items: nowG } ); }
		if ( here.length ) { groups.push( { label: __( 'HERE' ), items: here } ); }
		var light = tkLight();
		if ( light.length ) { groups.push( { label: __( 'LIGHT' ), items: light } ); }
		groups.push( { label: __( 'LOG' ), items: log } );
		return groups;
	}
	// Each group renders as: a tracked uppercase heading (the divider — no icon),
	// then its items joined by middle-dots. The face contrast (display heading vs
	// readout data) and the dot/space hierarchy do the structural work.
	function tkSeqHTML() {
		return tkGroups().map( function ( g ) {
			var items = g.items.map( function ( it, i ) {
				return ( i ? '<span class="ticker__sep" aria-hidden="true">·</span>' : '' )
					+ '<span class="ticker__item ' + it.c + '"><span class="ticker__val">' + it.h + '</span></span>';
			} ).join( '' );
			return '<span class="ticker__group"><span class="ticker__head">' + g.label + '</span>' + items + '</span>';
		} ).join( '' );
	}
	function renderTicker() {
		if ( ! tickerTrack ) { return; }
		var seq = tkSeqHTML();
		tickerTrack.innerHTML = '<span class="ticker__seq">' + seq + '</span>'
			+ '<span class="ticker__seq">' + seq + '</span>';
		var seqW = tickerTrack.firstChild.getBoundingClientRect().width;   // one loop = one sequence
		tkLightSig = tkLight().map( function ( it ) { return it.c; } ).join();   // baseline for refreshLight
		if ( mastheadCrawl ) { mastheadCrawl.start( seqW ); }
	}
	// Per-minute LIGHT upkeep: update the live readouts in place (golden countdown,
	// daylight, blue hour) so the crawl never restarts; but when the set of items
	// changes (day→dusk→night) rebuild the track once so items can come and go.
	function refreshLight() {
		if ( tkLight().map( function ( it ) { return it.c; } ).join() !== tkLightSig ) { renderTicker(); return; }
		setTk( 'tk-golden', tkGolden() );
		setTk( 'tk-daylight', tkDaylight() );
		setTk( 'tk-blue', tkBlue() );
	}
	// In-place text swap for a recurring item (time, id) — avoids rebuilding the
	// track, which would restart the crawl.
	function setTk( cls, text ) {
		if ( ! tickerTrack ) { return; }
		var els = tickerTrack.getElementsByClassName( cls ), i, val;
		for ( i = 0; i < els.length; i++ ) {
			val = els[ i ].getElementsByClassName( 'ticker__val' )[ 0 ];
			if ( val ) { val.textContent = text; }
		}
	}

	// ── Ticker motion ───────────────────────────────────────────────────────────
	// Hybrid crawl: CSS @keyframes ticker-crawl owns the AMBIENT crawl (no rAF at
	// rest, the win), JS takes over during a finger scrub and the post-flick decay,
	// then hands back to CSS once the friction-eased velocity settles within ε of
	// the ambient speed. Both speeds are matched because JS sets --ticker-dur =
	// seqW / TK_SPEED, so the handoff doesn't change crawl speed. Under
	// prefers-reduced-motion we leave the (disabled) CSS animation alone and never
	// attach scrub listeners.
	// One crawl per strip (the masthead's, and the Match screen's next-match ticker):
	// makeCrawl( track, durProp ) owns a track's motion; .start( seqW ) (re)starts it
	// once one sequence's width is measured. The track's CSS rule must run
	// `ticker-crawl var(<durProp>)`, and its parent takes the pointer.
	var tkReduce = prefersReduce.matches;
	var TK_TAU   = 0.45;              // s — friction time constant (≈1.5s to settle)
	var TK_VMAX  = 1800;              // px/sec flick clamp
	var TK_EPS   = 0.5;               // px/sec — settle window for the JS→CSS handoff

	function makeCrawl( track, durProp ) {
		var seqW = 0;                  // px width of one sequence — the wrap point
		var offset = 0;                // px scrolled left out of view; wraps at seqW
		var vel = TK_SPEED;            // current px/sec; eases toward TK_SPEED when idle
		var raf = 0, lastFrame = 0, dragging = false;
		var dragX = 0, dragOff = 0, moveX = 0, moveT = 0;
		var cssDriven = false;         // true while CSS owns the crawl (rAF idle)

		// Read the CSS animation's current translateX so JS can pick up the same offset.
		function readCssOffset() {
			var m = getComputedStyle( track ).transform;
			if ( ! m || m === 'none' ) { return 0; }
			try {
				var off = -( new DOMMatrixReadOnly( m ) ).m41;   // CSS translateX is negative; store positive
				if ( seqW > 0 ) { off = ( ( off % seqW ) + seqW ) % seqW; }
				return off;
			} catch ( e ) { return 0; }
		}
		// Snapshot the live offset off the CSS animation, then KILL the animation so
		// JS-written transform actually takes effect. CSS animations live in their own
		// cascade origin ABOVE inline styles — pausing isn't enough (the paused frame
		// still owns the property). Setting animation-name: none releases it, while
		// leaving animation-delay / the duration set inline for the hand-back.
		function takeOverFromCSS() {
			offset = readCssOffset();
			// Preempt the next paint with the same offset, so the kill+rAF gap can't flash.
			track.style.transform     = 'translateX(' + ( -offset ).toFixed( 2 ) + 'px)';
			track.style.animationName = 'none';
			cssDriven = false;
			lastFrame = 0;
			if ( ! raf ) { raf = requestAnimationFrame( frame ); }
		}
		// Hand the crawl back: seek the CSS animation to the current pixel offset via
		// a negative animation-delay, then clear the inline animation-name so the CSS
		// rule's `ticker-crawl` re-asserts and takes over. Because the duration is
		// seqW / TK_SPEED, delay = -offset / TK_SPEED lands the CSS phase exactly on
		// offset — no visual jump.
		function handBackToCSS() {
			if ( seqW <= 0 ) { return; }
			track.style.animationDelay = ( -( offset / TK_SPEED ) ) + 's';
			track.style.animationName  = '';      // clear inline → CSS rule's name applies
			track.style.transform      = '';      // CSS animation now owns transform
			cssDriven = true;
			cancelAnimationFrame( raf );
			raf = 0;
			vel = TK_SPEED;
		}
		function frame( t ) {
			var dt = lastFrame ? ( t - lastFrame ) / 1000 : 0;
			lastFrame = t;
			if ( dt > 0.05 ) { dt = 0.05; }                                 // clamp tab-switch gaps
			if ( ! dragging ) {
				vel = TK_SPEED + ( vel - TK_SPEED ) * Math.exp( -dt / TK_TAU );   // ease to ambient
				offset += vel * dt;
				// Settled within ε of ambient — hand the crawl back to CSS and stop rAF.
				if ( Math.abs( vel - TK_SPEED ) < TK_EPS ) {
					if ( seqW > 0 ) { offset = ( ( offset % seqW ) + seqW ) % seqW; }
					handBackToCSS();
					return;
				}
			}
			if ( seqW > 0 ) {
				offset %= seqW;
				if ( offset < 0 ) { offset += seqW; }
			}
			track.style.transform = 'translateX(' + ( -offset ).toFixed( 2 ) + 'px)';
			raf = requestAnimationFrame( frame );
		}
		function start( width ) {
			seqW = width;
			if ( tkReduce ) { return; }                                     // CSS rule disables animation
			if ( seqW > 0 ) { track.style.setProperty( durProp, ( seqW / TK_SPEED ) + 's' ); }
			// Mid-scrub or mid-flick: keep rAF in control by killing the CSS animation
			// outright (animation-name: none releases the cascade so JS transform wins).
			if ( dragging || ( raf && Math.abs( vel - TK_SPEED ) >= TK_EPS ) ) {
				track.style.animationName = 'none';
				cssDriven = false;
				if ( ! raf ) { lastFrame = 0; raf = requestAnimationFrame( frame ); }
			} else {
				handBackToCSS();
			}
		}
		function down( x ) {
			dragging = true;
			// Coming off the ambient CSS crawl — snapshot the live phase before pausing it.
			if ( cssDriven ) { takeOverFromCSS(); }
			dragX = x; dragOff = offset;
			moveX = x; moveT = Date.now();
			vel = 0;
		}
		function move( x ) {
			if ( ! dragging ) { return; }
			offset = dragOff - ( x - dragX );                              // finger right → reveal earlier items
			var now = Date.now(), dtt = ( now - moveT ) / 1000;
			if ( dtt > 0 ) {                                                // flick speed = opposite of the finger
				vel = Math.max( -TK_VMAX, Math.min( TK_VMAX, -( x - moveX ) / dtt ) );
			}
			moveX = x; moveT = now;
		}
		function up() {
			dragging = false;          // the loop now decays vel (the flick) back to TK_SPEED
			lastFrame = 0;             // skip a dt spike on the first post-release frame
		}
		var el = track.parentNode;
		if ( el && ! tkReduce ) {
			el.addEventListener( 'pointerdown', function ( e ) {
				if ( el.setPointerCapture ) { try { el.setPointerCapture( e.pointerId ); } catch ( err ) {} }
				down( e.clientX );
			} );
			el.addEventListener( 'pointermove',   function ( e ) { move( e.clientX ); } );
			el.addEventListener( 'pointerup',     up );
			el.addEventListener( 'pointercancel', up );
		}
		return { start: start };
	}
	var mastheadCrawl = tickerTrack ? makeCrawl( tickerTrack, '--ticker-dur' ) : null;
	lastTime = '';        // re-seed: populate tkTime/tkDate before the first build
	updateClock();
	renderTicker();
	// Brandon loads with font-display:swap, so the first measure can predate it.
	// The sequence width is the wrap point now (not just a speed), so a stale width shows as a
	// seam gap — re-measure once the real font is in. (offset is preserved.)
	if ( document.fonts && document.fonts.ready ) {
		document.fonts.ready.then( renderTicker ).catch( function () {} );
	}

	// ── Current-moment data (place · temp · sky) ─────────────────────────────────
	// Device GPS → the /now endpoint (the server reverse-geocodes + fetches current
	// weather with the plugin's existing keys, so nothing leaks client-side). Both
	// the coordinates and the resolved payload are cached in localStorage: coords for
	// 10 min so location stays current between posts, the payload for 30 min so the
	// ticker paints instantly from cache then refreshes. Every failure path is silent —
	// the item is simply omitted (permission denied / offline / no API keys configured).
	var GEO_KEY = 'nop_post_geo', NOW_KEY = 'nop_post_now';
	var GEO_TTL = 10 * 60 * 1000, NOW_TTL = 30 * 60 * 1000;

	// The current place, captured from the same /now resolution the ticker uses, so
	// the opt-in geotag can attach it without a second lookup. Populated as coords
	// (GEO_KEY) and the reverse-geocode (renderNow) resolve.
	var geoLat = null, geoLon = null, geoLocality = '', geoCountry = '';

	// Pirate Weather icon keyword → riso glyph (sun/moon reuse the flight-path art).
	var WX_SUN  = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="12" r="5"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="12" y1="1.5" x2="12" y2="4.5"/><line x1="12" y1="19.5" x2="12" y2="22.5"/><line x1="1.5" y1="12" x2="4.5" y2="12"/><line x1="19.5" y1="12" x2="22.5" y2="12"/><line x1="4.4" y1="4.4" x2="6.5" y2="6.5"/><line x1="17.5" y1="17.5" x2="19.6" y2="19.6"/><line x1="4.4" y1="19.6" x2="6.5" y2="17.5"/><line x1="17.5" y1="6.5" x2="19.6" y2="4.4"/></g></svg>';
	var WX_MOON = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8Z"/></svg>';
	var WX_CLOUD = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.5 18a4.5 4.5 0 0 1-.5-8.97 6 6 0 0 1 11.64-1.2A4 4 0 0 1 17.5 18h-11Z"/></svg>';
	var WX_RAIN  = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.5 15a4.5 4.5 0 0 1-.5-8.97 6 6 0 0 1 11.64-1.2A4 4 0 0 1 17.5 15h-11Z"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="8" y1="18.5" x2="7" y2="21.5"/><line x1="12" y1="18.5" x2="11" y2="21.5"/><line x1="16" y1="18.5" x2="15" y2="21.5"/></g></svg>';
	var WX_SNOW  = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6.5 15a4.5 4.5 0 0 1-.5-8.97 6 6 0 0 1 11.64-1.2A4 4 0 0 1 17.5 15h-11Z"/><circle cx="8" cy="20" r="1"/><circle cx="12" cy="21.3" r="1"/><circle cx="16" cy="20" r="1"/></svg>';
	var WX_FOG   = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="4" y1="8" x2="20" y2="8"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="6" y1="16" x2="18" y2="16"/></svg>';
	var WX_WIND  = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 9h10.5a2.5 2.5 0 1 0-2.5-2.5"/><path d="M3 14h14a2.5 2.5 0 1 1-2.5 2.5"/></svg>';
	var WX_PCD   = '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="8" cy="7.5" r="3"/><g stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><line x1="8" y1="1.6" x2="8" y2="2.9"/><line x1="2.1" y1="7.5" x2="3.4" y2="7.5"/><line x1="3.4" y1="2.9" x2="4.4" y2="3.9"/><line x1="12.6" y1="2.9" x2="11.6" y2="3.9"/></g><path d="M9 19a4 4 0 0 1-.4-7.98 5.3 5.3 0 0 1 10.3-1A3.6 3.6 0 0 1 18.6 19H9Z"/></svg>';
	var WX_PCN   = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.5 3.4A4.4 4.4 0 1 0 9 10.3 3.7 3.7 0 0 1 13.5 3.4Z"/><path d="M9 19a4 4 0 0 1-.4-7.98 5.3 5.3 0 0 1 10.3-1A3.6 3.6 0 0 1 18.6 19H9Z"/></svg>';
	var WX_ICON = {
		'clear-day': WX_SUN, 'clear-night': WX_MOON, 'cloudy': WX_CLOUD,
		'partly-cloudy-day': WX_PCD, 'partly-cloudy-night': WX_PCN,
		'rain': WX_RAIN, 'snow': WX_SNOW, 'sleet': WX_RAIN, 'wind': WX_WIND, 'fog': WX_FOG
	};

	function readJSON( k ) { try { return JSON.parse( localStorage.getItem( k ) ); } catch ( e ) { return null; } }
	function writeJSON( k, v ) { try { localStorage.setItem( k, JSON.stringify( v ) ); } catch ( e ) {} }

	function renderNow( d ) {
		if ( ! d ) { return; }
		tkPlace = d.place ? ( d.country ? d.place + ', ' + d.country : d.place ) : '';
		geoLocality = d.place || '';
		geoCountry  = d.country || '';
		updateLocationUI();   // fill the geotag readout if the toggle is on
		// Show both units — Belfast thinks in °C, but the °F is a free, useful glance.
		// Derive °F from the rounded °C so the two never disagree at a rounding edge
		// (a raw 11.7° would otherwise print "12°C / 53°F", which reads as a bug).
		tkTemp = '';
		if ( d.temp_c != null && d.temp_c !== '' ) {
			var c = Math.round( d.temp_c );
			tkTemp = c + '°C / ' + Math.round( c * 9 / 5 + 32 ) + '°F';
		}
		tkSky = '';
		if ( d.summary || d.icon ) {
			var icon = WX_ICON[ d.icon ] || '';
			tkSky = ( icon ? '<span class="ticker__icon" aria-hidden="true">' + icon + '</span>' : '' ) + escHtml( d.summary || '' );
		}
		tkSunset  = d.sunset  ? Number( d.sunset )  : 0;   // golden hour / daylight derive from this
		tkSunrise = d.sunrise ? Number( d.sunrise ) : 0;   // daylight-left + the dawn readout
		tkMoon    = ( d.moonphase != null && d.moonphase !== '' ) ? moonLabel( Number( d.moonphase ) ) : '';
		renderTicker();   // rebuild once now that place/temp/sky/sun/moon have resolved
	}

	function fetchNow( lat, lon ) {
		geoLat = lat; geoLon = lon;
		var sep = NOP.nowUrl.indexOf( '?' ) >= 0 ? '&' : '?';
		var opts = { headers: { 'X-WP-Nonce': NOP.nonce } };
		// Bound the request — a hung network would otherwise leave the moment data
		// pending forever; a timeout aborts into the same silent catch as any failure.
		if ( AbortSignal.timeout ) { opts.signal = AbortSignal.timeout( 8000 ); }
		fetch( NOP.nowUrl + sep + 'lat=' + encodeURIComponent( lat ) + '&lon=' + encodeURIComponent( lon ), opts )
			.then( function ( r ) {
				if ( ! r.ok ) { console.warn( '[nop /now] HTTP', r.status, r.statusText ); return null; }
				return r.json();
			} )
			.then( function ( d ) {
				if ( ! d ) { return; }
				// Surface "endpoint OK but no useful data" — usually a server-side key
				// (Pirate Weather / Geoapify) or a transient provider failure.
				if ( ! d.place && d.temp_c == null && ! d.summary ) {
					console.warn( '[nop /now] response was empty', d );
				}
				renderNow( d );
				writeJSON( NOW_KEY, { data: d, ts: Date.now() } );
			} )
			.catch( function ( e ) { console.warn( '[nop /now] network error', e ); } );
	}

	function withCoords( cb, allowPrompt ) {
		var g = readJSON( GEO_KEY );
		if ( g && g.lat != null && ( Date.now() - g.ts ) < GEO_TTL ) { cb( g.lat, g.lon ); return; }
		// Never ask for location on page load — only when the reader taps the mark (or
		// turns on the geotag). It's friendlier not to prompt until there's intent, and
		// it clears the Lighthouse "geolocation on start" flag.
		if ( ! allowPrompt ) { return; }
		if ( ! navigator.geolocation ) { console.warn( '[nop /now] no Geolocation API' ); return; }
		navigator.geolocation.getCurrentPosition(
			function ( pos ) {
				var lat = pos.coords.latitude, lon = pos.coords.longitude;
				writeJSON( GEO_KEY, { lat: lat, lon: lon, ts: Date.now() } );
				cb( lat, lon );
			},
			function ( err ) {
				// PERMISSION_DENIED=1 / POSITION_UNAVAILABLE=2 / TIMEOUT=3.
				console.warn( '[nop /now] geolocation error', err && err.code, err && err.message );
			},
			{ enableHighAccuracy: true, timeout: 10000, maximumAge: GEO_TTL }
		);
	}

	// "Useful" = the payload has at least one of the three HERE fields populated.
	// An all-empty response (Pirate Weather quota, Geoapify timeout, etc.) used to
	// poison the cache for the full 30-min TTL — the early-return would pin no-data
	// and never re-fetch, leaving no console breadcrumb. Treat empty as no-cache.
	function isUsefulNow( d ) {
		return !! ( d && ( d.place || d.temp_c != null || d.summary ) );
	}
	function loadNow( allowPrompt ) {
		var cached = readJSON( NOW_KEY );
		var geo    = readJSON( GEO_KEY );
		if ( geo && geo.lat != null ) { geoLat = geo.lat; geoLon = geo.lon; }   // seed coords for the geotag
		var useful = cached && isUsefulNow( cached.data );
		if ( useful ) { renderNow( cached.data ); }                                          // paint instantly
		if ( useful && ( Date.now() - cached.ts ) < NOW_TTL ) { return; }                    // still fresh
		withCoords( fetchNow, allowPrompt );
	}
	loadNow();   // startup: cached-only — never prompts for location (tap the mark to load)
	// Refresh the moment when the tab becomes visible again — cached-only (no prompt),
	// so it repaints from fresh coords if we have them but never asks for location off a
	// background→foreground transition. Also covers pull-to-refresh and bfcache restores.
	// (pageshow is wrapped so its event isn't passed as allowPrompt.)
	document.addEventListener( 'visibilitychange', function () {
		if ( document.visibilityState === 'visible' ) { loadNow(); updateClock(); scheduleClock(); }
	} );
	window.addEventListener( 'pageshow', function () { loadNow(); } );
	// The mark doubles as the "load the moment" control: tap it to fetch place · temp ·
	// sky (asking for location the first time), so the page never prompts on its own.
	var nowBtn = document.getElementById( 'nowBtn' );
	if ( nowBtn ) { nowBtn.addEventListener( 'click', function () { loadNow( true ); } ); }

	// ── Type configuration ────────────────────────────────────────────────────

	var TYPE_CONFIG = {
		note:     { urlProp: null,           hasContent: true,  hasTags: true,  hasPhoto: true, hasLocation: true, contentPlaceholder: __( 'Write a note…' ), contentHint: __( 'Write a note, or add a photo.' ) },
		photo:    { urlProp: null,           hasContent: true,  hasTags: true,  hasPhoto: true, hasLocation: true, contentPlaceholder: __( 'What are we looking at?' ) },
		reply:    { urlProp: 'in-reply-to',  hasContent: true,  hasTags: false, hasPhoto: true, urlLabel: __( 'In reply to' ), contentPlaceholder: __( 'Say your piece…' ), urlHint: __( "Paste the URL you're replying to" ) },
		like:     { urlProp: 'like-of',      hasContent: false, hasTags: false, urlLabel: __( 'Liking' ), urlHint: __( "Paste the URL you're liking" ) },
		bookmark: { urlProp: 'bookmark-of',  hasContent: true,  hasTags: true,  urlLabel: __( 'Bookmarking' ), contentPlaceholder: __( 'A note to future you…' ), urlHint: __( 'Paste the URL to bookmark' ) },
		repost:   { urlProp: 'repost-of',    hasContent: false, hasTags: false, urlLabel: __( 'Reposting' ), urlHint: __( "Paste the URL you're reposting" ) },
		quote:    { urlProp: null,           hasContent: true,  hasTags: true,  hasCite: true, hasQuoteLink: true, hasQuoteComment: true, contentPlaceholder: __( 'The quote itself…' ), contentHint: __( 'Add the quote itself.' ) },
		story:    { urlProp: null,           hasContent: true,  hasTags: true,  hasStoryMedia: true, hasLocation: true, contentPlaceholder: __( 'Add a caption (optional)…' ) },
		rsvp:     { urlProp: 'in-reply-to',  hasContent: true,  hasTags: false, urlLabel: __( 'Event' ), contentPlaceholder: __( 'Add a word (optional)…' ), hasRsvp: true, urlHint: __( "Paste the event's URL" ) },
		// A take on the match: sent as a note, tied to the match (see buildPayload and the match card).
		match:    { urlProp: null,           hasContent: true,  hasTags: false, hasPhoto: true, contentPlaceholder: __( 'Your take…' ), contentHint: __( 'Write your take, or add a photo.' ) },
	};

	var currentType   = 'note';
	var selectedFiles = [];
	var photoAlts     = [];
	var currentRsvp   = 'yes';
	var includeLocation = false;   // opt-in geotag for note/photo
	var altWarningDismissed = false;   // one-shot: "Post anyway" past the missing-alt nudge

	// ── DOM refs ──────────────────────────────────────────────────────────────

	var postBtn      = document.getElementById( 'postBtn' );
	var fieldUrl     = document.getElementById( 'fieldUrl' );
	var fieldRsvp    = document.getElementById( 'fieldRsvp' );
	var fieldPhoto   = document.getElementById( 'fieldPhoto' );
	var fieldContent = document.getElementById( 'fieldContent' );
	var fieldTags    = document.getElementById( 'fieldTags' );
	var urlInput     = document.getElementById( 'typeUrl' );
	var contentInput  = document.getElementById( 'content' );
	var picker       = document.getElementById( 'photoPicker' );
	var docket       = document.getElementById( 'docket' );
	var docketKind   = document.getElementById( 'docketKind' );
	var kindInfoToggle = document.getElementById( 'kindInfoToggle' );
	var kindInfo       = document.getElementById( 'kindInfo' );
	var clearBtn     = document.getElementById( 'clearBtn' );
	var slipRef      = document.getElementById( 'slipRef' );
	var slipHost     = document.getElementById( 'slipHost' );
	var slipPath     = document.getElementById( 'slipPath' );
	var slipTitle    = document.getElementById( 'slipTitle' );
	var slipExcerpt  = document.getElementById( 'slipExcerpt' );
	var fieldEvent      = document.getElementById( 'fieldEvent' );
	var eventName       = document.getElementById( 'eventName' );
	var eventStartDate  = document.getElementById( 'eventStartDate' );
	var eventStartTime  = document.getElementById( 'eventStartTime' );
	var eventLocation   = document.getElementById( 'eventLocation' );
	var eventImage      = document.getElementById( 'eventImage' );
	var eventPoster     = document.getElementById( 'eventPoster' );
	var eventPosterImg  = document.getElementById( 'eventPosterImg' );
	var eventPosterRm   = document.getElementById( 'eventPosterRemove' );
	var eventStatus     = document.getElementById( 'eventStatus' );
	var fieldLocation   = document.getElementById( 'fieldLocation' );
	var locationCheck   = document.getElementById( 'locationCheck' );
	var locationPlace   = document.getElementById( 'locationPlace' );
	var scheduleCheck   = document.getElementById( 'scheduleCheck' );
	var scheduleDate    = document.getElementById( 'scheduleDate' );
	var scheduleTime    = document.getElementById( 'scheduleTime' );
	var scheduleFields  = document.getElementById( 'scheduleFields' );
	var postLabel       = document.querySelector( '.btn-primary__label' );
	var postLabelText   = postLabel ? postLabel.textContent : __( 'Post' );   // the i18n'd "Post"
	var saveDraftBtn    = document.getElementById( 'saveDraftBtn' );
	var draftsBtn       = document.getElementById( 'draftsBtn' );
	var draftsCount     = document.getElementById( 'draftsCount' );
	var draftsList      = document.getElementById( 'draftsList' );
	var draftsClose     = document.getElementById( 'draftsClose' );
	var sentBtn         = document.getElementById( 'sentBtn' );
	var sentCount       = document.getElementById( 'sentCount' );
	var sentList        = document.getElementById( 'sentList' );
	var sentClose       = document.getElementById( 'sentClose' );

	// Apply (or clear) the hot-linked event poster: hidden input carries the URL
	// through to the Micropub payload, the <figure> is just author confirmation
	// ("yep, that's the show"). Empty/missing URL hides the figure.
	function setEventPoster( url ) {
		url = ( url || '' ).trim();
		if ( eventImage ) { eventImage.value = url; }
		if ( ! eventPoster || ! eventPosterImg ) { return; }
		if ( url ) {
			eventPosterImg.src = url;
			eventPoster.hidden = false;
		} else {
			eventPosterImg.removeAttribute( 'src' );
			eventPoster.hidden = true;
		}
	}
	if ( eventPosterRm ) {
		eventPosterRm.addEventListener( 'click', function () {
			setEventPoster( '' );
			saveDraft();
		} );
	}

	// The event start rides as a single ISO string ("YYYY-MM-DD" when only the
	// date is known, "YYYY-MM-DDTHH:MM" when a time was set, blank when unknown).
	// These helpers join/split that string against the two inputs so the draft
	// and Micropub payload shapes stay simple while the form represents
	// date-only honestly. Only dt-start is captured — an RSVP records the single
	// day the author is attending, not the event's full run.
	function joinEventDt( dateEl, timeEl ) {
		var d = dateEl ? dateEl.value.trim() : '';
		var t = timeEl ? timeEl.value.trim() : '';
		if ( ! d ) { return ''; }
		return t ? d + 'T' + t : d;
	}
	function splitEventDt( dateEl, timeEl, value ) {
		value = ( value || '' ).trim();
		var m = value.match( /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/ );
		if ( dateEl ) { dateEl.value = m ? m[1] : ''; }
		if ( timeEl ) { timeEl.value = ( m && m[2] ) ? m[2] : ''; }
	}

	// ── Scheduling ───────────────────────────────────────────────────────────
	function pad2( n ) { return ( '0' + n ).slice( -2 ); }

	// The date+time pickers → a UTC ISO instant. WordPress runs PHP in UTC, so we
	// convert the author's LOCAL pick to UTC here (a zone-less string would be read
	// as UTC and land at the wrong hour). Returns null unless a FUTURE time is set —
	// anything at/in the past just posts now.
	function getScheduledAt() {
		if ( ! scheduleCheck || ! scheduleCheck.checked || ! scheduleDate || ! scheduleDate.value ) { return null; }
		var t     = ( scheduleTime && scheduleTime.value ) ? scheduleTime.value : '00:00';
		var local = new Date( scheduleDate.value + 'T' + t );   // parsed in the device's zone
		if ( isNaN( local.getTime() ) || local.getTime() <= Date.now() + 30000 ) { return null; }
		return local.toISOString();
	}

	// The POST pill reads "Schedule" once a valid future time is set, else "Post".
	function updatePostLabel() {
		if ( postLabel ) { postLabel.textContent = getScheduledAt() ? __( 'Schedule' ) : postLabelText; }
		updateScheduleNote();
	}

	// A lapsed schedule time posts NOW (getScheduledAt rejects the past) — say so
	// inline rather than surprising the author after they tap. Fires whenever the
	// toggle is on with a date set but no valid future time comes back.
	function updateScheduleNote() {
		var note = document.getElementById( 'scheduleNote' );
		if ( ! note ) { return; }
		note.hidden = ! ( scheduleCheck && scheduleCheck.checked && scheduleDate && scheduleDate.value && ! getScheduledAt() );
	}

	if ( scheduleCheck ) {
		scheduleCheck.addEventListener( 'change', function () {
			if ( scheduleFields ) { scheduleFields.hidden = ! scheduleCheck.checked; }
			// Default to ~1h out so the author only nudges it.
			if ( scheduleCheck.checked && scheduleDate && ! scheduleDate.value ) {
				var soon = new Date( Date.now() + 60 * 60 * 1000 );
				scheduleDate.value = soon.getFullYear() + '-' + pad2( soon.getMonth() + 1 ) + '-' + pad2( soon.getDate() );
				if ( scheduleTime ) { scheduleTime.value = pad2( soon.getHours() ) + ':' + pad2( soon.getMinutes() ); }
			}
			updatePostLabel(); saveDraft();
		} );
		if ( scheduleDate ) { scheduleDate.addEventListener( 'change', function () { updatePostLabel(); saveDraft(); } ); }
		if ( scheduleTime ) { scheduleTime.addEventListener( 'change', function () { updatePostLabel(); saveDraft(); } ); }
	}
	// The event URL the detail fetch last ran against — so an unchanged URL
	// (re-blur, keystroke after the value settled) doesn't re-hit the endpoint.
	var fetchedEventUrl = '';

	// The docket's printed filing line — kind · serial · date — re-stamped on each
	// kind switch (and after a post, when the serial bumps).
	function fillDocketHeader( type ) {
		var lbl = document.querySelector( '.type-btn[data-type="' + type + '"] .type-btn__label' );
		if ( docketKind )   { docketKind.textContent = lbl ? lbl.textContent : type; }
		// Refresh the inline explainer for the new kind (stays in sync whether the
		// panel is open or closed, so flipping through kinds reads each one's blurb).
		if ( kindInfo ) { kindInfo.textContent = ( NOP.kindInfo && NOP.kindInfo[ type ] ) || ''; }
	}

	// Tapping the kind title in the filing line reveals a one-line explainer for
	// the current kind — what it's for, and how it differs from the close ones.
	if ( kindInfoToggle && kindInfo ) {
		kindInfoToggle.addEventListener( 'click', function () {
			var open = kindInfo.hidden;
			kindInfo.hidden = ! open;
			kindInfoToggle.setAttribute( 'aria-expanded', open ? 'true' : 'false' );
		} );
	}

	// The rotating prompt — the textarea's own placeholder, so it sits exactly where typed text will.
	function setPrompt( text ) { contentInput.placeholder = text; }
	// The note placeholder — one of a rotating set of openers.
	function notePlaceholder() { return notePrompt; }
	// Fallback for browsers without CSS field-sizing (Firefox today). Native
	// field-sizing: content on .compose-field handles the rest for free.
	var hasFieldSizing    = window.CSS && CSS.supports && CSS.supports( 'field-sizing', 'content' );
	// Scroll-driven CSS handles --reveal natively on the four fade overlays where
	// supported (Chrome/Edge ship, Safari 26+, Firefox pending) — the JS writers
	// below no-op out so we skip a per-scroll var write everywhere supported.
	var hasScrollTimeline = window.CSS && CSS.supports && CSS.supports( 'animation-timeline', 'scroll()' );
	function autoGrowContent() {
		if ( ! hasFieldSizing ) {
			contentInput.style.height = 'auto';
			contentInput.style.height = contentInput.scrollHeight + 'px';
		}
		updateScrollFades();
	}
	var composeScroll = document.querySelector( '.compose-scroll' );
	var fadeTop       = document.querySelector( '.scroll-fade-top' );
	var fadeBottom    = document.querySelector( '.scroll-fade-bottom' );
	// --reveal (0..1) drives the mask's ALPHA only — the shadow is a fixed-depth
	// layer cast at the seam (its mask stops sit at constant px, see style.scss),
	// so it fades in over RAMP as you scroll and holds; it never deepens with the
	// content's length. RAMP is the fade-in distance, not the shadow's pixel depth.
	// Distance left to scroll → 0..1 shadow alpha, over the same 240px ramp on both
	// axes so the shadows grow at one rate whichever way you scroll.
	function setReveal( el, distance ) {
		if ( el ) { el.style.setProperty( '--reveal', Math.min( Math.max( distance, 0 ) / 240, 1 ) ); }
	}
	function updateScrollFades() {
		if ( hasScrollTimeline || ! composeScroll ) return;
		var top = composeScroll.scrollTop;
		setReveal( fadeTop, top );
		setReveal( fadeBottom, composeScroll.scrollHeight - composeScroll.clientHeight - top );
	}
	// Vertical clip of the kind-strip edge-shadows. The box is anchored at the strip's
	// resting top and runs --strip-extra px past it; --vclip hides that tail from the
	// bottom. One formula spans both directions: hidden = extra + scrollTop, clamped.
	// At rest (0) it clips the whole tail → only the strip band shows; scrolling DOWN
	// adds to it (the strip leaves under the masthead); an overscroll pull-down makes
	// scrollTop negative → clips LESS → the tail's tiled dots fill the opening gap.
	// Writing a clip — never background-position — can't swim.
	var stripExtra = 600, stripH = 0, lastVclip = '';
	function updateTypeClip() {
		if ( ! composeScroll || ( ! typeShadowLeft && ! typeShadowRight ) ) { return; }
		var hidden = Math.max( 0, Math.min( stripExtra + composeScroll.scrollTop, stripH + stripExtra ) );
		var v = hidden.toFixed( 2 ) + 'px';
		// Skip the write when the clip hasn't moved. The strip is ~one band tall, so
		// past it --vclip sits clamped at its max for the rest of a long scroll — this
		// drops every one of those redundant style writes (the bulk of the scroll).
		if ( v === lastVclip ) { return; }
		lastVclip = v;
		if ( typeShadowLeft )  { typeShadowLeft.style.setProperty(  '--vclip', v ); }
		if ( typeShadowRight ) { typeShadowRight.style.setProperty( '--vclip', v ); }
	}
	// Coalesce scroll events into one paint-aligned write: the rAF callback reads
	// scrollTop at paint time, so the clip uses the freshest position the frame can
	// have — closing the lag that flashed the tail over the docket on a hard fling,
	// without a scroll-timeline. Init/resize call updateTypeClip() directly.
	var clipRAF = 0;
	function scheduleTypeClip() {
		if ( clipRAF ) { return; }
		clipRAF = requestAnimationFrame( function () { clipRAF = 0; updateTypeClip(); } );
	}
	// ONE master dot grid: every dot layer is anchored to the VIEWPORT origin (0,0),
	// so the surround, the phone interior and the swell-shadows all share the same
	// fixed grid and register exactly — the dots never move, scrolling just slides
	// content over them and the masks/opacity reveal the shadow dots in place.
	// background-position is per-box, so cancel each box's viewport offset mod pitch.
	function gridPitch() { return parseFloat( getComputedStyle( root ).getPropertyValue( '--grain-pitch' ) ) || 4; }
	function lockXY( left, top, pitch ) {
		function m( v ) { return ( ( v % pitch ) + pitch ) % pitch; }
		return ( -m( left ) ).toFixed( 2 ) + 'px ' + ( -m( top ) ).toFixed( 2 ) + 'px';
	}
	function lockEl( el, pitch ) {
		if ( ! el ) { return; }
		var r = el.getBoundingClientRect();
		el.style.backgroundPosition = lockXY( r.left, r.top, pitch );
	}
	// Page grain alignment — lock every dot layer's background-position to one
	// viewport-origin grid (iOS Safari has no working background-attachment:fixed,
	// so we phase-lock by JS). The scroll-fades are sticky — pinned to the scroller's
	// edges — so their lock comes from those STABLE edges and never needs a per-scroll
	// recompute (which is what desynced on iOS momentum scroll). The kind-strip
	// edge-shadows now live in #view-compose (which never scrolls), so they lock the
	// same way — once, from a box that never moves.
	function alignHalftone() {
		if ( ! composeScroll ) { return; }
		var pitch = gridPitch();
		// Phone interior grain — mobile: .app carries it; desktop: the .app::before
		// card, fed a CSS var (a pseudo-element has no JS box of its own).
		lockEl( app, pitch );
		var ar = app.getBoundingClientRect();
		var cs = getComputedStyle( app );
		var bl = parseFloat( cs.borderLeftWidth ) || 0;
		var bt = parseFloat( cs.borderTopWidth )  || 0;
		var st = parseFloat( cs.getPropertyValue( '--safe-top' ) ) || 0;
		app.style.setProperty( '--cardpos', lockXY( ar.left + bl, ar.top + bt + st, pitch ) );
		// Shadow overlays — same grid (replaces background-attachment:fixed). The
		// scroll-fades stick to the scroller's top/bottom, so lock from those edges.
		var sr = composeScroll.getBoundingClientRect();
		if ( fadeTop )    { fadeTop.style.backgroundPosition    = lockXY( sr.left, sr.top, pitch ); }
		if ( fadeBottom ) { fadeBottom.style.backgroundPosition = lockXY( sr.left, sr.bottom - fadeBottom.offsetHeight, pitch ); }
		// The kind-strip edge-shadows live in #view-compose (which never scrolls), not
		// in the strip, so their dots lock to the universal grid ONCE and never swim.
		// Measure the strip's resting band so they sit exactly over it, then phase-lock
		// their dots — both stay valid for every scroll, with no per-frame work.
		if ( viewCompose && typeGridWrap ) {
			var vr = viewCompose.getBoundingClientRect();
			var wr = typeGridWrap.getBoundingClientRect();
			stripH     = wr.height;
			stripExtra = Math.round( window.innerHeight );   // tail long enough to outrun any rubber-band
			viewCompose.style.setProperty( '--strip-top',   ( wr.top - vr.top ).toFixed( 2 ) + 'px' );
			viewCompose.style.setProperty( '--strip-h',     stripH.toFixed( 2 ) + 'px' );
			viewCompose.style.setProperty( '--strip-extra', stripExtra + 'px' );
			updateTypeClip();                                // re-clip to the freshly measured band
		}
		lockEl( typeShadowLeft, pitch );
		lockEl( typeShadowRight, pitch );
	}
	if ( ! hasScrollTimeline ) {
		composeScroll.addEventListener( 'scroll', updateScrollFades, { passive: true } );
	}
	// --vclip is JS-driven for everyone (overscroll is outside any scroll-timeline),
	// so this listener is always on — unlike updateScrollFades, which is the fallback.
	// rAF-coalesced so the write lands in step with paint.
	composeScroll.addEventListener( 'scroll', scheduleTypeClip, { passive: true } );

	// Horizontal scroll-fades for the kind row — same ramp-by-distance as the
	// vertical ones, so the left/right halftone edges fade in by how far there is
	// left to scroll. The right one is visible on load (Repost/RSVP sit off-screen).
	var typeBar         = document.getElementById( 'typeBar' );
	var typeGridWrap    = document.querySelector( '.type-grid-wrap' );
	var viewCompose     = document.getElementById( 'view-compose' );
	var typeShadowLeft  = document.querySelector( '.type-shadow-left' );
	var typeShadowRight = document.querySelector( '.type-shadow-right' );
	function updateTypeFades() {
		if ( hasScrollTimeline || ! typeBar ) { return; }
		var left = typeBar.scrollLeft;
		setReveal( typeShadowLeft, left );
		setReveal( typeShadowRight, typeBar.scrollWidth - typeBar.clientWidth - left );
	}
	if ( ! hasScrollTimeline ) {
		typeBar.addEventListener( 'scroll', updateTypeFades, { passive: true } );
	}

	var resizeRAF;
	window.addEventListener( 'resize', function () {
		cancelAnimationFrame( resizeRAF );
		resizeRAF = requestAnimationFrame( function () { updateScrollFades(); alignHalftone(); updateTypeFades(); } );
	} );

	var photoInput   = document.getElementById( 'photoInput' );
	var thumbs       = document.getElementById( 'thumbnails' );
	var altTexts     = document.getElementById( 'altTexts' );
	var quoteComment      = document.getElementById( 'quoteComment' );
	var fieldQuoteComment = document.getElementById( 'fieldQuoteComment' );
	var citeAuthor   = document.getElementById( 'citeAuthor' );
	var fieldCite    = document.getElementById( 'fieldCite' );
	var quoteLink    = document.getElementById( 'quoteLink' );
	var fieldQuoteLink = document.getElementById( 'fieldQuoteLink' );
	var privateCheck = document.getElementById( 'privateCheck' );
	var fieldStory    = document.getElementById( 'fieldStory' );
	var storyInput    = document.getElementById( 'storyInput' );
	var storyPrompt   = document.getElementById( 'storyPrompt' );
	var storyPreview  = document.getElementById( 'storyPreview' );
	var storyPhotoPreview = document.getElementById( 'storyPhotoPreview' );
	var storyRemove   = document.getElementById( 'storyRemove' );
	var storyPicker   = document.getElementById( 'storyPicker' );
	var storyAltWrap  = document.getElementById( 'storyAltTexts' );
	var storyAlt      = document.getElementById( 'storyAlt' );
	var storyAltSame  = document.getElementById( 'storyAltSame' );
	var storyVideo      = null;   // { blob, name, type } — a picked clip
	var storyPhoto      = null;   // { blob, name, type } — a picked still (alternative to the clip)
	var storyPoster     = null;   // { blob, name, type } — captured first frame of a clip (optional)
	var storyPreviewUrl = '';     // object URL for the <video>/<img> preview
	var specimen      = document.getElementById( 'urlSpecimen' );
	var specimenGlyph = document.getElementById( 'specimenGlyph' );
	var specimenHint  = document.getElementById( 'specimenHint' );
	var specimenHost  = document.getElementById( 'specimenHost' );
	var specimenPath  = document.getElementById( 'specimenPath' );
	var specimenTitle = document.getElementById( 'specimenTitle' );

	// URL specimen — on URL-only kinds the empty space below the field shows the
	// kind glyph as a watermark; once the URL parses it becomes a type specimen
	// of the target's hostname, confirming what you're about to act on.
	// Parses the URL field and drives the two URL readouts: the big watermark
	// specimen on URL-only kinds (like/repost), and the printed reference slip on
	// kinds that also write (reply/bookmark/rsvp). Forward-compat: the slip's
	// title/excerpt slots stay hidden until a future server fetch fills them.
	function updateSpecimen() {
		var cfg          = TYPE_CONFIG[ currentType ];
		var specimenKind = !! cfg.urlProp && ! cfg.hasContent;   // like, repost
		var slipKind     = !! cfg.urlProp && cfg.hasContent;     // reply, bookmark, rsvp

		specimen.hidden = ! specimenKind;
		if ( slipRef ) { slipRef.hidden = true; }
		if ( ! cfg.urlProp ) { return; }                         // note/photo — neither

		var parsed = null;
		var raw    = urlInput.value.trim();
		if ( raw ) {
			try { parsed = new URL( raw ); } catch ( e ) {}
		}
		var filled = !! ( parsed && parsed.hostname );
		var host   = filled ? parsed.hostname.replace( /^www\./, '' ) : '';
		var path   = filled ? ( parsed.pathname + parsed.search ) : '';

		// Reply / bookmark / rsvp — the printed reference line on the docket.
		if ( slipKind ) {
			if ( slipRef ) {
				slipRef.hidden = ! filled;
				if ( filled ) {
					slipHost.textContent = host;
					slipPath.textContent = ( path === '/' ) ? '' : path;
				}
			}
			return;
		}

		// Like / repost — the big watermark specimen.
		specimenGlyph.hidden = filled;
		specimenHint.hidden  = filled;
		specimenHost.hidden  = ! filled;
		if ( filled ) {
			specimenHost.textContent = host;
			specimenPath.textContent = path;
			specimenPath.hidden = path === '/';
		} else {
			specimenPath.hidden = true;
			if ( specimenTitle ) { specimenTitle.hidden = true; }
			specimenHint.textContent = cfg.urlHint || __( 'Paste a URL' );
			specimenGlyph.innerHTML = '';
			var icon = document.querySelector( '.type-btn[data-type="' + currentType + '"] .type-btn__icon svg' );
			if ( icon ) {
				var big = icon.cloneNode( true );
				big.setAttribute( 'width', '96' );
				big.setAttribute( 'height', '96' );
				specimenGlyph.appendChild( big );
			}
		}
	}

	// ── RSVP event lookup ───────────────────────────────────────────────────────
	// Pasting the event URL on an RSVP fetches the event's name / start / end /
	// location from the page (mf2 h-event → JSON-LD → OG → <title>) and fills the
	// editable fields. Best-effort: a miss just shows the manual-entry hint.
	//
	// The status line names the source that matched so the author knows whether
	// they're trusting rich structured data (mf2 / JSON-LD) or a thin fallback
	// (just the page title — usually a sign the URL was an index/listing page).

	var EVENT_SOURCE_LABEL = {
		mf2:       'microformats h-event',
		jsonld:    'schema.org/Event',
		opengraph: 'Open Graph',
		title:     'page title',
	};

	function setEventStatus( state, source ) {
		if ( ! eventStatus ) { return; }
		var msg = '';
		if ( state === 'loading' ) {
			msg = __( 'Fetching event details…' );
		} else if ( state === 'found' ) {
			var label = EVENT_SOURCE_LABEL[ source ];
			msg = label ? sprintf( __( 'Found via %s.' ), label ) : __( 'Found event details.' );
		} else if ( state === 'thin' ) {
			msg = __( 'Only the page title was readable — please fill in the details.' );
		} else if ( state === 'empty' || state === 'error' ) {
			msg = __( 'Couldn’t find event data — please fill in manually.' );
		}
		eventStatus.textContent = msg;
		eventStatus.hidden      = ! msg;
		eventStatus.className   = 'event-status' + ( state ? ' is-' + state : '' );
	}

	function fetchEvent( url ) {
		url = ( url || '' ).trim();
		if ( currentType !== 'rsvp' || ! url || url === fetchedEventUrl || ! NOP.fetchEventUrl ) { return; }
		try { new URL( url ); } catch ( e ) { return; }
		fetchedEventUrl = url;
		setEventStatus( 'loading' );

		fetch( NOP.fetchEventUrl, {
			method:  'POST',
			headers: { 'X-WP-Nonce': nonce, 'Content-Type': 'application/json' },
			body:    JSON.stringify( { url: url } ),
		} ).then( function ( r ) {
			return r.ok ? r.json() : null;
		} ).then( function ( d ) {
			if ( ! d || ! d.source ) { setEventStatus( 'empty' ); return; }
			// Fill from the fetch; anything it returns wins (the author can still
			// edit), anything it misses is left for manual entry. start/end may be
			// date-only — splitEventDt fills the date and leaves the time blank in
			// that case, rather than inventing midnight.
			if ( d.name )     { eventName.value     = d.name; }
			if ( d.start )    { splitEventDt( eventStartDate, eventStartTime, d.start ); }
			if ( d.location ) { eventLocation.value = d.location; }
			if ( d.image )    { setEventPoster( d.image ); }
			// "Thin" = only a name came back (no date and no location). Usually a
			// page-title fallback or a venue/listings page that exposes an og:title
			// but nothing else useful. Flag it so the author knows to step in.
			var thin = ! d.start && ! d.location;
			setEventStatus( thin ? 'thin' : 'found', d.source );
			saveDraft();
		} ).catch( function () {
			setEventStatus( 'error' );
		} );
	}

	var fetchEventSoon = debounce( function () { fetchEvent( urlInput.value ); }, 600 );

	// ── URL context preview ───────────────────────────────────────────────────────
	// reply / like / bookmark / repost all act on a URL. Fetch a lightweight
	// preview of the target (title / author / excerpt) so you see WHAT you're acting
	// on rather than a bare hostname. Best-effort: a miss leaves the host/path slip
	// as-is and stays quiet. RSVP has its own richer event lookup, so it's excluded.

	var fetchedContextUrl = '';

	// True for the kinds that should preview their target: any URL kind except RSVP.
	function isContextKind() {
		var cfg = TYPE_CONFIG[ currentType ];
		return !! cfg.urlProp && currentType !== 'rsvp';
	}

	function clearContextPreview() {
		if ( slipTitle )     { slipTitle.hidden     = true; slipTitle.textContent     = ''; }
		if ( slipExcerpt )   { slipExcerpt.hidden   = true; slipExcerpt.textContent   = ''; }
		if ( specimenTitle ) { specimenTitle.hidden = true; specimenTitle.textContent = ''; }
	}

	function applyContextPreview( d ) {
		if ( ! d || ! d.source ) { return; }
		var title   = ( d.title   || '' ).trim();
		var excerpt = ( d.excerpt || '' ).trim();
		var author  = ( d.author  || '' ).trim();
		// reply / bookmark write alongside the link → fill the printed slip's
		// title + excerpt slots. like / repost are URL-only → show the title under
		// the big hostname specimen.
		if ( TYPE_CONFIG[ currentType ].hasContent ) {
			if ( slipTitle )   { slipTitle.textContent   = title;   slipTitle.hidden   = ! title; }
			if ( slipExcerpt ) { slipExcerpt.textContent = excerpt; slipExcerpt.hidden = ! excerpt; }
		} else if ( specimenTitle ) {
			var headline = title || author;
			specimenTitle.textContent = headline;
			specimenTitle.hidden      = ! headline;
		}
	}

	function fetchContext( url ) {
		url = ( url || '' ).trim();
		if ( ! isContextKind() || ! url || url === fetchedContextUrl || ! NOP.fetchContextUrl ) { return; }
		try { new URL( url ); } catch ( e ) { return; }
		fetchedContextUrl = url;

		fetch( NOP.fetchContextUrl, {
			method:  'POST',
			headers: { 'X-WP-Nonce': nonce, 'Content-Type': 'application/json' },
			body:    JSON.stringify( { url: url } ),
		} ).then( function ( r ) {
			return r.ok ? r.json() : null;
		} ).then( function ( d ) {
			// Drop a stale response if the field changed (or the kind switched) while
			// the request was in flight.
			if ( urlInput.value.trim() !== url || ! isContextKind() ) { return; }
			applyContextPreview( d );
		} ).catch( function () {} );
	}

	var fetchContextSoon = debounce( function () { fetchContext( urlInput.value ); }, 600 );

	// ── Location (opt-in geotag) ──────────────────────────────────────────────────
	// note / photo can carry the device's current place. Off by default; turning it
	// on attaches the coordinates + the reverse-geocoded place the ticker already
	// resolved. Coordinates are only requested when you ask for them here, so a plain
	// post never touches geolocation.

	// "Belfast, United Kingdom" from the resolved parts, or '' when nothing's known.
	function locationLabel() {
		var parts = [];
		if ( geoLocality ) { parts.push( geoLocality ); }
		if ( geoCountry )  { parts.push( geoCountry ); }
		return parts.join( ', ' );
	}

	// Reflect the toggle + resolved place into the readout. When on but the place
	// hasn't resolved yet, show a quiet "Locating…" rather than an empty chip.
	function updateLocationUI() {
		if ( ! locationPlace ) { return; }
		if ( ! includeLocation ) {
			locationPlace.hidden = true;
			locationPlace.textContent = '';
			return;
		}
		var label = locationLabel();
		locationPlace.hidden = false;
		locationPlace.textContent = label || ( geoLat != null ? '…' : __( 'Locating…' ) );
	}

	if ( locationCheck ) {
		locationCheck.addEventListener( 'change', function () {
			includeLocation = locationCheck.checked;
			if ( navigator.vibrate ) { navigator.vibrate( 8 ); }
			if ( includeLocation ) { loadNow( true ); }
			updateLocationUI();
			saveDraft();
		} );
	}

	// ── Syndicators ───────────────────────────────────────────────────────────
	// Targets are inlined server-side (NOP.syndicateTo) — no fetch needed.

	// Re-rendered whenever the kind changes: photo-only targets (Pixelfed) only
	// appear on photo posts. A new kind starts from its default (site-only kinds
	// unticked); re-rendering the same kind keeps the visitor's ticks.
	var syndicatorsKind = null;
	function renderSyndicators() {
		var box  = document.getElementById( 'syndicators' );
		var prev = {};
		if ( syndicatorsKind === currentType ) {
			box.querySelectorAll( 'input[type=checkbox]' ).forEach( function (cb) { prev[ cb.value ] = cb.checked; } );
		}
		syndicatorsKind = currentType;
		var byDefault = ( NOP.siteOnlyKinds || [] ).indexOf( currentType ) === -1;

		var synTo = ( NOP.syndicateTo || [] ).filter( function (s) {
			return ! s.kinds || s.kinds.indexOf( currentType ) !== -1;
		} );
		if ( ! synTo.length ) {
			box.innerHTML = '';
			document.getElementById( 'fieldSyndicate' ).hidden = true;
			return;
		}
		box.innerHTML = synTo.map( function (s) {
			var checked = ( s.uid in prev ) ? prev[ s.uid ] : byDefault;
			return '<label class="stamp">'
				+ '<input type="checkbox" class="sr-only" value="' + escHtml( s.uid ) + '"' + ( checked ? ' checked' : '' ) + '>'
				+ '<span class="stamp__face">' + escHtml( s.name ) + '</span>'
				+ '</label>';
		} ).join( '' );
		document.getElementById( 'fieldSyndicate' ).hidden = false;
		updateCounter();
	}
	renderSyndicators();

	// ── Tags ──────────────────────────────────────────────────────────────────
	// The chip field: solid chips plus a text input that adds on Enter/comma/blur
	// and backspace-deletes, with a quick-chips panel showing most-used terms at
	// rest and live REST matches (wp/v2/tags) while typing.

	function makeChipField( ids, searchUrl ) {
		var input   = document.getElementById( ids.input );
		var field   = document.getElementById( ids.field );
		var chipsEl = document.getElementById( ids.chips );
		var quick   = document.getElementById( ids.quick );
		var items   = [];
		// The server-rendered most-used chips — restored whenever the input is
		// empty, and swapped for live search matches while the user types.
		var defaultQuick = quick ? quick.innerHTML : '';
		var searchSeq = 0;   // guards against out-of-order search responses
		var searchTimer;

		field.addEventListener( 'click', function (e) {
			var btn = e.target.closest( '.tag-chip__remove' );
			if ( btn ) {
				items.splice( parseInt( btn.dataset.index, 10 ), 1 );
				render();
				saveDraft();
				input.focus();   // the re-render removed the focused button; land somewhere sane
				return;
			}
			input.focus();
		} );

		// Most-used chips: revealed only while the field is in use, so they cost
		// no space at rest. Tap to add, tap again to remove; stays in sync with
		// the chip list however a term was added/removed (see render below).
		if ( quick ) {
			// Open while focus is anywhere in the row — the input OR a chip, so Tab can
			// walk into the panel without it folding away under the keyboard.
			var foldTimer;
			var row = quick.parentNode;
			row.addEventListener( 'focusin', function () {
				clearTimeout( foldTimer );
				quick.classList.add( 'is-open' );
			} );
			row.addEventListener( 'focusout', function ( e ) {
				if ( row.contains( e.relatedTarget ) ) { return; }
				// Delay the fold so a chip tap (which momentarily blurs the input)
				// doesn't collapse the panel mid-interaction — the click handler
				// re-focuses the input, cancelling this.
				foldTimer = setTimeout( function () { quick.classList.remove( 'is-open' ); }, 200 );
			} );
			// Keep focus in the input while a chip is tapped. Without this the tap's
			// mousedown blurs the input, whose blur handler re-renders the panel —
			// detaching the tapped button before its click can fire (and minting any
			// half-typed query as a real term on the way).
			quick.addEventListener( 'mousedown', function (e) { e.preventDefault(); } );
			quick.addEventListener( 'click', function (e) {
				var btn = e.target.closest( '.quick-tag' );
				if ( ! btn ) return;
				var name = btn.dataset.tag;
				var idx = items.indexOf( name );
				if ( idx === -1 ) { items.push( name ); } else { items.splice( idx, 1 ); }
				render();
				saveDraft();
				// A tap commits a suggestion — clear the query and revert to most-used
				// so the next term starts from a clean panel.
				input.value = '';
				clearTimeout( searchTimer );
				renderQuick( defaultQuick );
				input.focus(); // keep the panel open + keyboard up for more taps
			} );
		}

		// Live search: while typing, the most-used panel becomes a matched-terms
		// panel sourced from the site's existing terms, so a tap completes an
		// existing one instead of silently minting a near-duplicate. Reverts to
		// the most-used set when the field is cleared or empties out.
		input.addEventListener( 'input', function () {
			if ( ! quick ) { return; }
			var q = input.value.trim();
			clearTimeout( searchTimer );
			if ( q === '' ) { renderQuick( defaultQuick ); return; }
			searchTimer = setTimeout( function () { search( q ); }, 180 );
		} );

		function renderQuick( html ) {
			if ( ! quick ) { return; }
			quick.innerHTML = html;
			syncUsed();   // re-sync the "already added" state onto the fresh chips
		}

		function syncUsed() {
			if ( ! quick ) { return; }
			quick.querySelectorAll( '.quick-tag' ).forEach( function (b) {
				var used = items.indexOf( b.dataset.tag ) !== -1;
				b.classList.toggle( 'is-used', used );
				b.setAttribute( 'aria-pressed', used ? 'true' : 'false' );
			} );
		}

		function quickChipHtml( name ) {
			return '<button type="button" class="quick-tag" data-tag="' + escHtml( name ) + '">' + escHtml( name ) + '</button>';
		}

		function search( q ) {
			if ( ! quick || ! searchUrl ) { return; }
			var seq = ++searchSeq;
			fetch(
				searchUrl + '?search=' + encodeURIComponent( q ) + '&per_page=8&orderby=count&order=desc&_fields=name',
				{ headers: { 'X-WP-Nonce': NOP.nonce }, credentials: 'same-origin' }
			)
				.then( function (r) { return r.ok ? r.json() : []; } )
				.then( function (list) {
					if ( seq !== searchSeq ) { return; }   // a newer keystroke already fired
					var matches = Array.isArray( list ) ? list : [];
					// No existing term matches → fall back to the most-used chips (never
					// leave the panel empty); Enter still mints the typed one as new.
					renderQuick( matches.length
						? matches.map( function (t) { return quickChipHtml( t.name ); } ).join( '' )
						: defaultQuick );
				} )
				.catch( function () { if ( seq === searchSeq ) { renderQuick( defaultQuick ); } } );
		}

		input.addEventListener( 'keydown', function (e) {
			if ( e.key === 'Enter' || e.key === ',' ) {
				e.preventDefault();
				add( input.value );
			} else if ( e.key === 'Backspace' && input.value === '' && items.length ) {
				items.pop();
				render();
				saveDraft();
			}
		} );

		input.addEventListener( 'blur', function ( e ) {
			// Tabbing into the suggestions isn't "done typing" — committing here would
			// re-render the panel and destroy the chip that's taking focus.
			if ( quick && quick.contains( e.relatedTarget ) ) { return; }
			add( input.value );
		} );

		function add( raw ) {
			var name = raw.trim().replace( /^,+|,+$/g, '' ).trim();
			if ( name && ! items.includes( name ) ) {
				items.push( name );
				render();
				saveDraft();
			}
			// Only reset the panel when a query had swapped it out — re-rendering an
			// untouched panel on every blur would drop keyboard focus on the floor.
			if ( raw === '' ) { return; }
			input.value = '';
			clearTimeout( searchTimer );
			renderQuick( defaultQuick );
		}

		function render() {
			chipsEl.innerHTML = items.map( function (name, i) {
				return '<span class="tag-chip">'
					+ escHtml( name )
					+ '<button class="tag-chip__remove" type="button" data-index="' + i + '" aria-label="' + escHtml( sprintf( __( 'Remove %s' ), name ) ) + '"><svg width="11" height="11" aria-hidden="true" focusable="false"><use href="#nop-x"/></svg></button>'
					+ '</span>';
			} ).join( '' );
			syncUsed();
		}

		return {
			get: function () { return items; },
			set: function ( next ) { items = next.slice(); render(); },
		};
	}

	var tagField = makeChipField( { input: 'tagInput', field: 'tagsField', chips: 'tagChips', quick: 'quickTags' }, NOP.tagsUrl );

	// ── Type switching ────────────────────────────────────────────────────────

	document.getElementById( 'typeBar' ).addEventListener( 'click', function (e) {
		var btn = e.target.closest( '.type-btn' );
		if ( ! btn ) { return; }
		// A short tick on an actual kind change — best-effort (iOS Safari ignores it),
		// the same nicety the Post button already gives on send.
		if ( btn.dataset.type !== currentType && navigator.vibrate ) { navigator.vibrate( 8 ); }
		switchType( btn.dataset.type );
	} );

	document.getElementById( 'rsvpToggle' ).addEventListener( 'click', function (e) {
		var btn = e.target.closest( '.rsvp-btn' );
		if ( ! btn || btn.dataset.rsvp === currentRsvp ) { return; }
		currentRsvp = btn.dataset.rsvp;
		if ( navigator.vibrate ) { navigator.vibrate( 8 ); }
		document.querySelectorAll( '.rsvp-btn' ).forEach( function (b) {
			var on = b.dataset.rsvp === currentRsvp;
			b.classList.toggle( 'is-active', on );
			b.setAttribute( 'aria-pressed', on ? 'true' : 'false' );
		} );
		saveDraft();
	} );

	function switchType( type ) {
		if ( ! TYPE_CONFIG[ type ] ) return;
		var kindChanged = type !== currentType;
		currentType = type;
		var cfg = TYPE_CONFIG[ type ];

		app.dataset.type = type;
		setInk( type );
		if ( type === 'match' ) { loadMatch(); }
		renderMatch();

		var activeBtn = null;
		document.querySelectorAll( '.type-btn' ).forEach( function (b) {
			var active = b.dataset.type === type;
			b.classList.toggle( 'is-active', active );
			b.setAttribute( 'aria-pressed', active ? 'true' : 'false' );
			if ( active ) { activeBtn = b; }
		} );
		// Only nudge the strip when the active badge is actually clipped at a scroll
		// edge, and only by the minimum to clear it. scrollIntoView('nearest') with
		// the 120px scroll-padding treated every near-edge (but fully visible) badge
		// as off-screen and yanked the strip sideways on each pick — this keeps a
		// visible badge put, so selecting no longer shifts the row.
		if ( activeBtn ) {
			var grid = activeBtn.parentElement;
			var br = activeBtn.getBoundingClientRect();
			var gr = grid.getBoundingClientRect();
			var edge = 8;  // just clear the container edge; fades stay a soft hint
			if ( br.left < gr.left + edge ) {
				grid.scrollBy( { left: br.left - gr.left - edge, behavior: 'smooth' } );
			} else if ( br.right > gr.right - edge ) {
				grid.scrollBy( { left: br.right - gr.right + edge, behavior: 'smooth' } );
			}
		}

		fieldUrl.hidden     = ! cfg.urlProp;
		fieldRsvp.hidden    = ! cfg.hasRsvp;
		if ( fieldEvent ) { fieldEvent.hidden = ! cfg.hasRsvp; }
		fieldPhoto.hidden   = ! cfg.hasPhoto;
		fieldContent.hidden = ! cfg.hasContent;
		fieldTags.hidden    = ! cfg.hasTags;
		if ( fieldLocation ) { fieldLocation.hidden = ! cfg.hasLocation; }
		if ( fieldQuoteComment ) { fieldQuoteComment.hidden = ! cfg.hasQuoteComment; }
		if ( fieldCite ) { fieldCite.hidden = ! cfg.hasCite; }
		if ( fieldQuoteLink ) { fieldQuoteLink.hidden = ! cfg.hasQuoteLink; }
		if ( fieldStory ) { fieldStory.hidden = ! cfg.hasStoryMedia; }

		// Note = a body-only card (the pure ruled writing page); every other kind
		// carries a printed-fields region.
		if ( docket ) { docket.classList.toggle( 'docket--body-only', ! cfg.urlProp && ! cfg.hasPhoto && ! cfg.hasRsvp ); }
		fillDocketHeader( type );

		if ( cfg.urlProp ) urlInput.setAttribute( 'aria-label', cfg.urlLabel || __( 'URL' ) );
		if ( cfg.hasContent ) {
			setPrompt( ( type === 'note' ) ? notePlaceholder() : ( cfg.contentPlaceholder || __( 'Write…' ) ) );
		}

		updateSpecimen();
		// Reset any previewed target, then re-preview if this kind already carries a
		// URL (a draft restore, or switching reply→bookmark with the link kept).
		clearContextPreview();
		fetchedContextUrl = '';
		if ( isContextKind() && urlInput.value.trim() ) { fetchContext( urlInput.value ); }
		renderSyndicators();
		updateLocationUI();
		updateCounter();
		saveDraft();
		updatePostBtn();
		autoGrowContent();
		setTimeout( nudgeStatusBar, 450 );
	}

	// ── Share-to-app ──────────────────────────────────────────────────────────
	// Prefill from URL params, so a share (Android share_target → ?title/text/url)
	// or an iOS Shortcut (?reply=/?bookmark=/?text= …) opens the right kind, filled.
	function applyShareParams() {
		var s = parseShareParams( location.search );
		var kind = s.kind, url = s.url, text = s.text;
		if ( ! kind ) { return false; }

		clearDraft();
		restoring = true;
		switchType( kind );
		var cfg = TYPE_CONFIG[ kind ];
		urlInput.value     = cfg.urlProp   ? url  : '';
		contentInput.value = cfg.hasContent ? text : '';
		restoring = false;

		updateSpecimen(); updatePostBtn(); updateCounter(); autoGrowContent();
		saveDraft();
		// Strip the params so a reload/relaunch doesn't re-prefill the same share.
		if ( window.history && history.replaceState ) { history.replaceState( {}, '', location.pathname ); }
		return true;
	}

	// ── Post button state ─────────────────────────────────────────────────────

	// What (if anything) the current kind still needs before it can post. Returns
	// null when ready; otherwise { hint, focus } — the one-line reason and the
	// field to send the author to. Drives both the button's "not charged" look
	// and the tap-to-learn-why nudge (a disabled button that says nothing is a
	// dead end; here the button stays live and explains itself).
	function postReadiness() {
		var cfg = TYPE_CONFIG[ currentType ];
		// A take needs a match to join: start it first (or there's no game today).
		if ( currentType === 'match' && ! ( matchState && matchState.state === 'live' ) ) {
			var start = document.getElementById( 'matchStart' );
			return start ? { hint: __( 'Start the match first.' ), focus: start } : { hint: __( 'No match today.' ), focus: matchCard };
		}
		if ( cfg.hasStoryMedia ) {
			return ( storyVideo || storyPhoto ) ? null : { hint: __( 'Pick a photo or a short clip.' ), focus: storyPrompt };
		}
		if ( currentType === 'photo' ) {
			return selectedFiles.length > 0 ? null : { hint: __( 'Add at least one photo.' ), focus: picker };
		}
		if ( cfg.urlProp ) {
			return urlInput.value.trim().length > 0 ? null : { hint: cfg.urlHint || __( 'Paste a link first.' ), focus: urlInput };
		}
		// A note posts on text alone, or on an attached image alone.
		if ( contentInput.value.trim().length > 0 || ( cfg.hasPhoto && selectedFiles.length > 0 ) ) { return null; }
		return { hint: cfg.contentHint || __( 'Write something first.' ), focus: contentInput };
	}

	function updatePostBtn() {
		// Keep the button clickable even when incomplete: a class carries the muted
		// "not charged" look (see .btn-primary.is-incomplete) while the click handler
		// turns a premature tap into a helpful nudge rather than silence.
		postBtn.classList.toggle( 'is-incomplete', !! postReadiness() );
		updateClearBtn();
	}

	// Clear lives in the docket header. It's only useful once the form has
	// something to clear — an empty compose page is its own affordance.
	// Piggybacks on updatePostBtn so every input/state change already calls it;
	// the dedicated event-field listeners (below) cover the fields that didn't
	// previously hook updatePostBtn (eventName, the date/time inputs, location).
	function hasFormContent() {
		if ( urlInput.value.trim() )       { return true; }
		if ( contentInput.value.trim() )   { return true; }
		if ( storyVideo || storyPhoto )    { return true; }
		if ( selectedFiles.length )        { return true; }
		if ( tagField.get().length )       { return true; }
		if ( eventName && eventName.value.trim() )           { return true; }
		if ( eventStartDate && eventStartDate.value )        { return true; }
		if ( eventStartTime && eventStartTime.value )        { return true; }
		if ( eventLocation && eventLocation.value.trim() )   { return true; }
		if ( eventImage && eventImage.value )                { return true; }
		return false;
	}
	function updateClearBtn() {
		if ( clearBtn ) { clearBtn.hidden = ! hasFormContent(); }
	}

	urlInput.addEventListener( 'input', function () {
		updateSpecimen(); updatePostBtn(); saveDraftSoon();
		if ( currentType === 'rsvp' ) { fetchEventSoon(); }
		else if ( isContextKind() ) {
			// Drop a stale preview the moment the URL changes, then re-fetch.
			if ( urlInput.value.trim() !== fetchedContextUrl ) { clearContextPreview(); }
			fetchContextSoon();
		}
	} );
	// Blur fetches immediately — covers a paste-then-tab-away before the debounce.
	urlInput.addEventListener( 'blur', function () {
		if ( currentType === 'rsvp' ) { fetchEvent( urlInput.value ); }
		else if ( isContextKind() ) { fetchContext( urlInput.value ); }
	} );
	contentInput.addEventListener( 'input', function () { updatePostBtn(); updateCounter(); saveDraftSoon(); autoGrowContent(); syncStoryAlt(); } );
	document.getElementById( 'syndicators' ).addEventListener( 'change', updateCounter );

	// Markdown affordance (hardware keyboards): ⌘/Ctrl+B and ⌘/Ctrl+I wrap the
	// selection in **bold** / *italic*. Converted to real <strong>/<em> on submit
	// (content[html]) so the blog renders formatting; socials strip it to plain.
	contentInput.addEventListener( 'keydown', function ( e ) {
		if ( ! ( e.metaKey || e.ctrlKey ) || e.altKey ) { return; }
		var k = ( e.key || '' ).toLowerCase();
		if ( k !== 'b' && k !== 'i' ) { return; }
		e.preventDefault();
		wrapSelection( k === 'b' ? '**' : '*' );
	} );

	function wrapSelection( mark ) {
		var el = contentInput, s = el.selectionStart, en = el.selectionEnd, v = el.value;
		var sel = v.slice( s, en );
		el.value = v.slice( 0, s ) + mark + sel + mark + v.slice( en );
		if ( sel ) { el.selectionStart = s + mark.length; el.selectionEnd = en + mark.length; }
		else { el.selectionStart = el.selectionEnd = s + mark.length; }
		el.dispatchEvent( new Event( 'input' ) );  // refresh counter/draft/auto-grow
		el.focus();
	}

	// Event-field input listeners — keep the Clear button's "form has content"
	// flag honest when the author types into the event detail fields. Each
	// also persists a draft on settle so a refresh mid-edit doesn't lose it.
	[ eventName, eventStartDate, eventStartTime, eventLocation ].forEach( function ( el ) {
		if ( ! el ) { return; }
		el.addEventListener( 'input',  function () { updatePostBtn(); saveDraftSoon(); } );
		el.addEventListener( 'change', function () { updatePostBtn(); saveDraft(); } );
	} );

	// Quote attribution / source link / comment — none gate Post (the passage does);
	// just persist them as you type. Private toggle saves on change.
	[ citeAuthor, quoteLink, quoteComment ].forEach( function ( el ) {
		if ( el ) { el.addEventListener( 'input', saveDraftSoon ); }
	} );

	// Auto-grow textareas: native field-sizing handles Chrome/Safari; shim Firefox by
	// writing height = scrollHeight on input AND on draft restore (programmatic value
	// sets fire no input event). The single-line metadata fields (.text-field--grow)
	// also swallow Enter so a hard newline never lands in a title/author/location.
	function autoGrowField( el ) {
		if ( hasFieldSizing || ! el ) { return; }
		el.style.height = 'auto';
		el.style.height = el.scrollHeight + 'px';
	}
	// Re-grow every field after a programmatic value change (draft restore, Clear) —
	// those don't fire 'input'. No-op where native field-sizing is present.
	function growAllFields() {
		if ( hasFieldSizing ) { return; }
		[].forEach.call( document.querySelectorAll( '.text-field--grow, .text-field--note' ), autoGrowField );
	}
	[].forEach.call( document.querySelectorAll( '.text-field--grow, .text-field--note' ), function ( el ) {
		el.addEventListener( 'input', function () { autoGrowField( el ); } );
		if ( el.classList.contains( 'text-field--grow' ) ) {
			el.addEventListener( 'keydown', function ( e ) {
				if ( e.key === 'Enter' ) { e.preventDefault(); }
			} );
		}
	} );
	if ( privateCheck ) { privateCheck.addEventListener( 'change', saveDraft ); }

	if ( clearBtn ) {
		clearBtn.addEventListener( 'click', function () {
			if ( navigator.vibrate ) { navigator.vibrate( 8 ); }
			var snapshot = formToPost();   // keeps photo/story blobs + alts, unlike the saved draft
			clearFields();
			showToast( __( 'Cleared' ), null, { label: __( 'Undo' ), onTap: function () { restoreSnapshot( snapshot ); } } );
		} );
	}

	// ── Photo picker ──────────────────────────────────────────────────────────

	picker.addEventListener( 'click', function () { photoInput.click(); } );
	picker.addEventListener( 'dragover', function (e) { e.preventDefault(); picker.classList.add( 'drag-over' ); } );
	picker.addEventListener( 'dragleave', function () { picker.classList.remove( 'drag-over' ); } );
	picker.addEventListener( 'drop', function (e) {
		e.preventDefault();
		picker.classList.remove( 'drag-over' );
		handleFiles( Array.from( e.dataTransfer.files ).filter( function (f) { return f.type.startsWith( 'image/' ); } ) );
	} );
	photoInput.addEventListener( 'change', function () { handleFiles( Array.from( photoInput.files ) ); } );

	// ── Story video picker ──────────────────────────────────────────────────────
	// One short self-hosted clip. The prompt taps through to the file input (the
	// `capture` attr lets a phone record straight in); on load we grab a poster
	// frame off a <canvas> so the rail/grid has a thumbnail. The writing area is
	// the optional caption. The blob rides in the post (structured-clone through
	// IndexedDB) so an offline story still replays.
	if ( storyInput && storyPrompt ) {
		storyPrompt.addEventListener( 'click', function () { storyInput.click(); } );
		storyInput.addEventListener( 'change', function () {
			var f = storyInput.files && storyInput.files[0];
			if ( ! f ) { return; }
			if ( /^video\//.test( f.type || '' ) ) { setStoryVideo( f ); }
			else { setStoryPhoto( f ); }
		} );
	}
	if ( storyRemove ) { storyRemove.addEventListener( 'click', clearStoryMedia ); }

	function setStoryVideo( file ) {
		clearStoryMedia();
		storyVideo      = { blob: file, name: file.name || 'story.mp4', type: file.type || 'video/mp4' };
		storyPreviewUrl = URL.createObjectURL( file );
		if ( storyPreview ) {
			storyPreview.src    = storyPreviewUrl;
			storyPreview.hidden = false;
			storyPreview.addEventListener( 'loadeddata', captureStoryPoster, { once: true } );
		}
		if ( storyPrompt ) { storyPrompt.hidden = true; }
		if ( storyRemove ) { storyRemove.hidden = false; }
		updatePostBtn();
	}

	function setStoryPhoto( file ) {
		clearStoryMedia();
		storyPhoto      = { blob: file, name: file.name || 'story.jpg', type: file.type || 'image/jpeg' };
		storyPreviewUrl = URL.createObjectURL( file );
		if ( storyPhotoPreview ) {
			storyPhotoPreview.src    = storyPreviewUrl;
			storyPhotoPreview.hidden = false;
		}
		if ( storyAltWrap ) { storyAltWrap.hidden = false; }
		syncStoryAlt();
		if ( storyPrompt ) { storyPrompt.hidden = true; }
		if ( storyRemove ) { storyRemove.hidden = false; }
		updatePostBtn();
	}

	// Draw the (slightly-seeked, to dodge a black frame) first frame to a canvas and
	// keep the JPEG as the poster. Best-effort — a codec the browser can't decode to
	// canvas just leaves storyPoster null and the rail falls back to the video frame.
	function captureStoryPoster() {
		var v = storyPreview;
		if ( ! v ) { return; }
		var grab = function () {
			try {
				var w = v.videoWidth || 720, h = v.videoHeight || 1280;
				var c = document.createElement( 'canvas' );
				c.width = w; c.height = h;
				c.getContext( '2d' ).drawImage( v, 0, 0, w, h );
				c.toBlob( function ( b ) {
					if ( b ) { storyPoster = { blob: b, name: 'poster.jpg', type: 'image/jpeg' }; }
				}, 'image/jpeg', 0.82 );
			} catch ( e ) {}
		};
		try {
			if ( v.currentTime < 0.1 && v.duration > 0.2 ) {
				v.addEventListener( 'seeked', grab, { once: true } );
				v.currentTime = Math.min( 0.1, v.duration / 2 );
			} else {
				grab();
			}
		} catch ( e ) { grab(); }
	}

	function clearStoryMedia() {
		storyVideo  = null;
		storyPhoto  = null;
		storyPoster = null;
		if ( storyPreviewUrl ) { URL.revokeObjectURL( storyPreviewUrl ); storyPreviewUrl = ''; }
		if ( storyPreview ) { storyPreview.removeAttribute( 'src' ); storyPreview.hidden = true; if ( storyPreview.load ) { storyPreview.load(); } }
		if ( storyPhotoPreview ) { storyPhotoPreview.removeAttribute( 'src' ); storyPhotoPreview.hidden = true; }
		if ( storyPrompt ) { storyPrompt.hidden = false; }
		if ( storyRemove ) { storyRemove.hidden = true; }
		if ( storyInput )  { storyInput.value = ''; }
		if ( storyAlt )     { storyAlt.value = ''; }
		if ( storyAltWrap ) { storyAltWrap.hidden = true; }
		syncStoryAlt();
		updatePostBtn();
	}

	// Story alt conscience: the ALT? flag rides the preview while a picked still
	// has no description, and "same as caption" only lights up once there's a
	// caption to copy. A clip never flags — its caption IS the description.
	function syncStoryAlt() {
		var described = !! ( storyAlt && storyAlt.value.trim() );
		if ( storyPicker )  { storyPicker.classList.toggle( 'is-missing-alt', !! storyPhoto && ! described ); }
		if ( storyAltSame ) { storyAltSame.disabled = ! contentInput.value.trim(); }
	}
	if ( storyAlt ) { storyAlt.addEventListener( 'input', syncStoryAlt ); }
	if ( storyAltSame ) {
		storyAltSame.addEventListener( 'click', function () {
			storyAlt.value = contentInput.value.trim();
			syncStoryAlt();
			storyAlt.focus();
		} );
	}

	// Render the selected prints + their alt slips from selectedFiles/photoAlts.
	// Split out so removePhoto() can re-render after dropping one (alt values kept).
	function renderThumbs() {
		thumbs.innerHTML  = '';
		altTexts.innerHTML = '';
		selectedFiles.forEach( function (file, i) {
			var cell       = document.createElement( 'figure' );
			cell.className = 'thumb';
			cell.dataset.index = i;          // current position — read back after a drag reorder
			// Alt-text conscience: flag a print with no alt yet (toggled live by the
			// alt input). The badge is always present; CSS shows it only when missing.
			cell.classList.toggle( 'is-missing-alt', ! ( photoAlts[ i ] || '' ).trim() );
			var img = document.createElement( 'img' );
			img.src = URL.createObjectURL( file );
			img.alt = '';
			cell.appendChild( img );
			var altFlag = document.createElement( 'span' );
			altFlag.className   = 'thumb__altflag';
			altFlag.textContent = __( 'ALT?' );
			altFlag.setAttribute( 'aria-hidden', 'true' );
			cell.appendChild( altFlag );
			// Ordinal badge — ties each print to its "Alt text N" slip below. Only when
			// there's more than one (single photo needs no number, like the alt label).
			if ( selectedFiles.length > 1 ) {
				var num = document.createElement( 'span' );
				num.className   = 'thumb__num';
				num.textContent = i + 1;
				num.setAttribute( 'aria-hidden', 'true' );   // decorative; aria-labels already carry the ordinal
				cell.appendChild( num );
			}
			var rm = document.createElement( 'button' );
			rm.type          = 'button';
			rm.className     = 'thumb__remove';
			rm.dataset.index = i;
			rm.innerHTML     = '<svg width="14" height="14" aria-hidden="true" focusable="false"><use href="#nop-x"/></svg>';
			rm.setAttribute( 'aria-label', sprintf( __( 'Remove photo %s' ), i + 1 ) );
			cell.appendChild( rm );
			thumbs.appendChild( cell );

			var row   = document.createElement( 'div' );
			row.className = 'alt-text-row';
			var lbl   = document.createElement( 'span' );
			lbl.className = 'alt-text-label';
			lbl.textContent = selectedFiles.length > 1
				? sprintf( __( 'Alt text %s' ), i + 1 )
				: __( 'Alt text' );
			var alt           = document.createElement( 'input' );
			alt.type          = 'text';
			alt.className     = 'thumb__alt';
			alt.placeholder   = __( 'Describe it…' );
			alt.autocomplete  = 'off';
			alt.value         = photoAlts[ i ] || '';
			alt.dataset.index = i;
			alt.setAttribute( 'aria-label', sprintf( __( 'Alt text for photo %s' ), i + 1 ) );
			row.appendChild( lbl );
			row.appendChild( alt );
			altTexts.appendChild( row );
		} );
		picker.querySelector( '.photo-picker__label' ).textContent = selectedFiles.length
			? sprintf( __( '%s selected' ), selectedFiles.length )
			: __( 'Add photos' );
		updatePostBtn();
	}
	function handleFiles( files ) {
		selectedFiles = files.slice( 0, 10 );
		photoAlts     = [];
		renderThumbs();
		saveDraft();
	}
	// Pull one print off the card — drop it (and its alt) from the selection, re-index.
	function removePhoto( i ) {
		selectedFiles.splice( i, 1 );
		photoAlts.splice( i, 1 );
		renderThumbs();
	}
	thumbs.addEventListener( 'click', function ( e ) {
		var btn = e.target.closest( '.thumb__remove' );
		if ( btn ) { removePhoto( parseInt( btn.dataset.index, 10 ) ); }
	} );

	altTexts.addEventListener( 'input', function (e) {
		if ( e.target.classList.contains( 'thumb__alt' ) ) {
			var idx = parseInt( e.target.dataset.index, 10 );
			photoAlts[ idx ] = e.target.value;
			var cell = thumbs.querySelector( '.thumb[data-index="' + idx + '"]' );
			if ( cell ) { cell.classList.toggle( 'is-missing-alt', ! e.target.value.trim() ); }
		}
	} );

	// ── Photo reorder (pointer drag) ────────────────────────────────────────────
	// Drag a print to reorder the set — its alt slip rides along. Pointer-based so
	// it works on touch (HTML5 draggable doesn't fire there at all). The DOM is
	// reordered live for feedback; the new order is committed back to
	// selectedFiles/photoAlts on drop, then both containers re-render in step.
	var dragEl = null, dragStartX = 0, dragStartY = 0, dragLifted = false;
	function thumbAtPoint( x, y ) {
		var nodes = thumbs.querySelectorAll( '.thumb' );
		for ( var i = 0; i < nodes.length; i++ ) {
			var r = nodes[ i ].getBoundingClientRect();
			if ( x >= r.left && x <= r.right && y >= r.top && y <= r.bottom ) { return nodes[ i ]; }
		}
		return null;
	}
	thumbs.addEventListener( 'pointerdown', function ( e ) {
		var fig = e.target.closest( '.thumb' );
		if ( ! fig || e.target.closest( '.thumb__remove' ) ) { return; }
		dragEl = fig; dragStartX = e.clientX; dragStartY = e.clientY; dragLifted = false;
	} );
	thumbs.addEventListener( 'pointermove', function ( e ) {
		if ( ! dragEl ) { return; }
		// A small threshold before "lifting" so a tap/scroll isn't hijacked as a drag.
		if ( ! dragLifted ) {
			if ( Math.abs( e.clientX - dragStartX ) + Math.abs( e.clientY - dragStartY ) < 8 ) { return; }
			dragLifted = true;
			dragEl.classList.add( 'is-dragging' );
			if ( thumbs.setPointerCapture ) { try { thumbs.setPointerCapture( e.pointerId ); } catch ( err ) {} }
			if ( navigator.vibrate ) { navigator.vibrate( 8 ); }
		}
		e.preventDefault();
		var over = thumbAtPoint( e.clientX, e.clientY );
		if ( over && over !== dragEl ) {
			var r     = over.getBoundingClientRect();
			var after = ( e.clientX - r.left ) > r.width / 2;
			thumbs.insertBefore( dragEl, after ? over.nextSibling : over );
		}
	} );
	function endThumbDrag() {
		if ( ! dragEl ) { return; }
		var lifted = dragLifted;
		dragEl.classList.remove( 'is-dragging' );
		dragEl = null; dragLifted = false;
		if ( ! lifted ) { return; }
		// Read the new DOM order (the data-index each print started at) and apply that
		// permutation to both arrays, then rebuild so indices/labels re-sync.
		var order = Array.prototype.map.call( thumbs.querySelectorAll( '.thumb' ), function ( n ) { return parseInt( n.dataset.index, 10 ); } );
		selectedFiles = order.map( function ( i ) { return selectedFiles[ i ]; } );
		photoAlts     = order.map( function ( i ) { return photoAlts[ i ] || ''; } );
		renderThumbs();
		saveDraft();
	}
	thumbs.addEventListener( 'pointerup', endThumbDrag );
	thumbs.addEventListener( 'pointercancel', endThumbDrag );

	// ── Post ──────────────────────────────────────────────────────────────────

	// The write nonce — refreshed from the server before a queue replay (the page
	// nonce can expire before connectivity returns). Live posts use it as-is.
	var nonce = NOP.nonce;

	// Send a text input's focus (or scroll a picker into view) so the author lands
	// exactly on the field that still needs filling — the accent focus rule then
	// marks it for free. Pickers aren't focused (that would spring the file dialog).
	function sendToField( el ) {
		if ( ! el ) { return; }
		if ( el === urlInput || el === contentInput ) { el.focus(); }
		else { el.scrollIntoView( { block: 'center', behavior: prefersReduce.matches ? 'auto' : 'smooth' } ); }
	}

	// Re-entry guard: online, showView('progress') hides the button before the
	// first await, but the offline path awaits queueAndAck with the compose view
	// still up — a rapid double-tap would queue the same post twice.
	var submitting = false;
	var pendingClientId = '';
	async function submitPost() {
		if ( submitting ) { return; }
		// A premature tap explains itself rather than doing nothing: say what's
		// missing and send the author to that field. (The button stays live — see
		// updatePostBtn — precisely so this can fire.)
		var need = postReadiness();
		if ( need ) {
			showToast( need.hint );
			sendToField( need.focus );
			return;
		}

		var post = formToPost();
		// One id per composed post, kept across "Try again" and the offline queue, so the
		// server can recognise a repeat of a post it already created (a response lost
		// after the post was made would otherwise publish and syndicate it twice).
		if ( ! pendingClientId ) { pendingClientId = ( window.crypto && crypto.randomUUID ) ? crypto.randomUUID() : String( Date.now() ) + Math.random().toString( 16 ).slice( 2 ); }
		post.clientId = pendingClientId;

		// Alt-text conscience: alt is lost the moment a photo syndicates, so nudge
		// once before sending if any selected print still has none. Soft — "Post
		// anyway" proceeds; ignoring it leaves you on the form to fill them in.
		if ( ! altWarningDismissed && ( TYPE_CONFIG[ currentType ].hasPhoto || TYPE_CONFIG[ currentType ].hasStoryMedia )
			&& post.files.some( function ( f ) { return ! ( f.alt || '' ).trim(); } ) ) {
			var missing = post.files.filter( function ( f ) { return ! ( f.alt || '' ).trim(); } ).length;
			showToast(
				missing === 1 ? sprintf( __( '%s photo needs alt text' ), missing ) : sprintf( __( '%s photos need alt text' ), missing ),
				'error',
				{ label: __( 'Post anyway' ), onTap: function () { altWarningDismissed = true; submitPost(); } }
			);
			return;
		}

		submitting = true;
		try {
			// Offline up front → straight to the queue (no point attempting the network).
			if ( ! navigator.onLine && window.indexedDB ) { await queueAndAck( post ); return; }

			showView( 'progress' );
			// A brief grace window before anything leaves the device — syndication to
			// public networks can't be pulled back, so give a few seconds to catch a
			// wrong kind or a typo. Undo returns to the form untouched.
			if ( await gracePeriod() ) { showView( 'compose' ); return; }
			var result = await sendPost( post, setProgress );
			recordKindUse( post.type );   // float this kind to the front next time
			setProgress( __( 'Sharing…' ), 0.97 );
			await delay( 600 );
			// The caption goes on the clipboard, ready to paste into a network that
			// doesn't syndicate — but say so: a silent clipboard overwrite loses whatever
			// the author had copied.
			var captionCopied = false;
			if ( post.type === 'photo' && post.content ) {
				await navigator.clipboard.writeText( post.content ).then( function () { captionCopied = true; } ).catch( function () {} );
			}
			await clearActiveDraft();   // a published draft leaves the drafts library
			// Delivery receipts need the post ID — the response carries it only
			// inside X-Edit-URL (…post.php?post=N). No syndication to watch for
			// scheduled (nothing sent yet), private, or no-targets posts.
			var idMatch   = /[?&]post=(\d+)/.exec( result.editUrl || '' );
			var receiptId = ( idMatch && ! post.scheduledAt && ! post.isPrivate && post.syndicateTo.length ) ? +idMatch[1] : 0;
			pendingClientId = '';
			showSuccess( result.permalink, result.editUrl, result.photoUrls, post.scheduledAt, receiptId );
			if ( captionCopied ) { showToast( __( 'Caption copied to clipboard' ) ); }
		} catch ( err ) {
			// A dropped connection mid-send → queue it rather than lose the post.
			if ( window.indexedDB && ( ! navigator.onLine || err instanceof TypeError ) ) {
				await queueAndAck( post );
			} else {
				showView( 'compose' );
				showToast( sprintf( __( 'Something went wrong: %s' ), err.message ), 'error', { label: __( 'Try again' ), onTap: submitPost } );
			}
		} finally {
			submitting = false;
		}
	}
	postBtn.addEventListener( 'click', submitPost );

	// Snapshot the form into a plain, storable post — photo Files ride along as
	// blobs (structured-clone keeps them through IndexedDB).
	function formToPost() {
		var files = [];
		if ( TYPE_CONFIG[ currentType ].hasPhoto ) {
			for ( var i = 0; i < selectedFiles.length; i++ ) {
				files.push( { blob: selectedFiles[ i ], name: selectedFiles[ i ].name || 'photo.jpg', type: selectedFiles[ i ].type || 'image/jpeg', alt: ( photoAlts[ i ] || '' ) } );
			}
		} else if ( TYPE_CONFIG[ currentType ].hasStoryMedia && storyPhoto ) {
			// A photo Story rides the normal photo path (→ props.photo → wp:image,
			// featured image); the caption stays as the post content, with its own
			// alt kept separate so the two aren't announced twice over.
			files.push( { blob: storyPhoto.blob, name: storyPhoto.name || 'story.jpg', type: storyPhoto.type || 'image/jpeg', alt: ( storyAlt ? storyAlt.value.trim() : '' ) } );
		}
		return {
			id:          'p' + Date.now() + '-' + Math.random().toString( 36 ).slice( 2, 7 ),
			type:        currentType,
			content:     contentInput.value.trim(),
			url:         urlInput.value.trim(),
			quoteComment: quoteComment ? quoteComment.value.trim() : '',
			cite:        citeAuthor ? citeAuthor.value.trim() : '',
			quoteLink:   quoteLink ? quoteLink.value.trim() : '',
			isPrivate:   !! ( privateCheck && privateCheck.checked ),
			rsvp:        currentRsvp,
			event:       {
				name:     eventName ? eventName.value.trim() : '',
				start:    joinEventDt( eventStartDate, eventStartTime ),
				location: eventLocation ? eventLocation.value.trim() : '',
				image:    eventImage ? eventImage.value.trim() : '',
			},
			tags:        tagField.get().slice(),
			scheduledAt: getScheduledAt(),
			location:    ( TYPE_CONFIG[ currentType ].hasLocation && includeLocation && geoLat != null )
				? { lat: geoLat, lon: geoLon, locality: geoLocality, country: geoCountry }
				: null,
			syndicateTo: Array.from( document.querySelectorAll( '#syndicators input[type="checkbox"]:checked' ), function ( cb ) { return cb.value; } ),
			files:       files,
			// The match this note is a take on (from the match card), with the minute it was written.
			match:       matchTie(),
			// Story clip + poster blobs (structured-clone survives the IndexedDB queue).
			// A photo Story carries no video — it rides along in `files` above.
			video:       ( TYPE_CONFIG[ currentType ].hasStoryMedia && storyVideo ) ? storyVideo : null,
			poster:      ( TYPE_CONFIG[ currentType ].hasStoryMedia && storyPoster ) ? storyPoster : null,
		};
	}

	// The single place a post is actually sent — shared by the live path and the
	// queue replay. Uploads photos, then creates the post via Micropub.
	async function sendPost( post, onProgress ) {
		var photoUrls = [];
		if ( post.files && post.files.length ) {
			for ( var i = 0; i < post.files.length; i++ ) {
				if ( onProgress ) { onProgress( sprintf( __( 'Uploading %1$s of %2$s…' ), i + 1, post.files.length ), ( i / post.files.length ) * 0.75 ); }
				var up = await uploadMedia( post.files[ i ].blob, post.files[ i ].name, post.files[ i ].type );
				photoUrls.push( up.source_url );
			}
		}
		// Story video (+ optional poster) — uploaded to our own media library so the
		// server reuses the attachment rather than re-downloading.
		var media = { videoUrl: '', posterUrl: '' };
		if ( post.video && post.video.blob ) {
			if ( onProgress ) { onProgress( __( 'Uploading video…' ), 0.45 ); }
			media.videoUrl = ( await uploadMedia( post.video.blob, post.video.name, post.video.type ) ).source_url;
			if ( post.poster && post.poster.blob ) {
				try { media.posterUrl = ( await uploadMedia( post.poster.blob, post.poster.name, post.poster.type ) ).source_url; } catch ( e ) {}
			}
		}
		if ( onProgress ) { onProgress( __( 'Posting…' ), 0.88 ); }
		var response = await fetch( NOP.micropubUrl, {
			method:  'POST',
			headers: { 'X-WP-Nonce': nonce, 'Content-Type': 'application/json' },
			body:    JSON.stringify( buildPayload( post, photoUrls, media ) ),
		} );
		if ( response.status !== 201 ) {
			var errBody = await response.json().catch( function () { return {}; } );
			throw new Error( errBody.message || sprintf( __( 'Posting failed (%s)' ), response.status ) );
		}
		return {
			permalink: response.headers.get( 'Location' ) || '',
			editUrl:   response.headers.get( 'X-Edit-URL' ) || '',
			photoUrls: photoUrls,
		};
	}

	// ── Markdown → HTML (bold/italic only) ────────────────────────────────────
	// Minimal, escape-first conversion. Bold is matched before italic so the **
	// pairs are consumed first, leaving single-* pairs for <em>. The result is
	// sent as Micropub content[html]; the server re-sanitises with wp_kses.
	function escHtmlText( s ) {
		return String( s ).replace( /&/g, '&amp;' ).replace( /</g, '&lt;' ).replace( />/g, '&gt;' );
	}
	function mdToHtml( text ) {
		return escHtmlText( text )
			.replace( /\*\*([^*]+)\*\*/g, '<strong>$1</strong>' )
			.replace( /\*([^*]+)\*/g, '<em>$1</em>' )
			.replace( /_([^_]+)_/g, '<em>$1</em>' );
	}
	// Plain text for the value fallback / socials: drop the markers, keep the words.
	function mdStrip( text ) {
		return String( text )
			.replace( /\*\*([^*]+)\*\*/g, '$1' )
			.replace( /\*([^*]+)\*/g, '$1' )
			.replace( /_([^_]+)_/g, '$1' );
	}

	function buildPayload( post, photoUrls, media ) {
		var cfg   = TYPE_CONFIG[ post.type ];
		var props = {};
		media = media || {};

		// A take from the match card: the hashtag goes on for the social copies, and the
		// match and minute ride along so the server ties it whenever it finally arrives.
		if ( post.match ) {
			if ( ! /#utb\b/i.test( post.content ) ) { post = Object.assign( {}, post, { content: ( post.content + ' #UTB' ).trim() } ); }
			if ( post.match.id )     { props[ 'nop-match' ] = [ String( post.match.id ) ]; }
			if ( post.match.minute ) { props[ 'nop-match-minute' ] = [ post.match.minute ]; }
		}

		props[ 'post-kind' ] = [ post.type === 'match' ? 'note' : post.type ];
		if ( post.clientId ) { props[ 'mp-client-id' ] = [ post.clientId ]; }

		// For a video story the caption rides as the clip's alt (→ figcaption under
		// the video), so don't also emit it as the post content. A photo story keeps
		// the caption as ordinary content (a paragraph under the image).
		var isVideoStory = cfg.hasStoryMedia && media.videoUrl;
		if ( post.content && cfg.hasContent && ! isVideoStory ) {
			// Emit content[html] only when the author actually used **bold**/*italic*;
			// otherwise keep the plain string so nothing downstream sees an object.
			var html = mdToHtml( post.content );
			props.content = ( html !== escHtmlText( post.content ) )
				? [ { html: html, value: mdStrip( post.content ) } ]
				: [ post.content ];
		}

		// Story (video): the self-hosted clip (+ optional poster frame). The server
		// (Note service → sideload_videos) reuses our uploaded attachment, sets the
		// poster as the featured image, and builds the wp:video block.
		if ( cfg.hasStoryMedia && media.videoUrl ) {
			var v = { primary: media.videoUrl };
			if ( media.posterUrl ) { v.poster = media.posterUrl; }
			if ( post.content )    { v.alt    = post.content; }
			props.video = [ v ];
		}

		// RSVP rides on in-reply-to (the event URL); the rsvp property is what makes
		// the server resolve it as an RSVP rather than a plain reply.
		if ( cfg.urlProp && post.url ) { props[ cfg.urlProp ] = [ post.url ]; }
		// Quote: content is the passage (→ blockquote); the cite is the attribution, the
		// link an OPTIONAL source (quotation-of), and the comment the author's own note.
		if ( cfg.hasCite && post.cite ) { props[ 'quote-cite' ] = [ post.cite ]; }
		if ( cfg.hasQuoteLink && post.quoteLink ) { props[ 'quotation-of' ] = [ post.quoteLink ]; }
		if ( cfg.hasQuoteComment && post.quoteComment ) { props[ 'quote-comment' ] = [ post.quoteComment ]; }
		// Private visibility (any kind) — keeps the post out of syndication, webmentions
		// and public feeds; the server maps it to WP `private` status.
		if ( post.isPrivate ) { props.visibility = [ 'private' ]; }
		if ( cfg.hasRsvp ) {
			props.rsvp = [ post.rsvp ];
			// Event detail (h-event) carried as extra Micropub properties; the RSVP
			// service maps each to its nop_indieweb_rsvp_event_* meta. Empty ones omitted.
			var ev = post.event || {};
			if ( ev.name )     { props[ 'event-name' ]     = [ ev.name ]; }
			if ( ev.start )    { props[ 'event-start' ]    = [ ev.start ]; }
			if ( ev.location ) { props[ 'event-location' ] = [ ev.location ]; }
			if ( ev.image )    { props[ 'event-photo' ]    = [ ev.image ]; }
		}

		// Alt text rides along as the server's array photo shape ({primary, alt});
		// sideload_photos copies it onto the attachment, where both the rendered
		// post and the Mastodon/Bluesky syndicators read it.
		if ( photoUrls && photoUrls.length ) {
			props.photo = photoUrls.map( function ( url, i ) {
				var alt = ( ( post.files[ i ] && post.files[ i ].alt ) || '' ).trim();
				return alt ? { primary: url, alt: alt } : url;
			} );
		}
		if ( cfg.hasTags && post.tags.length ) { props.category = post.tags.slice(); }

		// Opt-in geotag: the coordinates as a geo: URI (the Micropub-standard simple
		// location value) plus the reverse-geocoded place as flat companions the
		// server maps onto the shared venue meta.
		if ( cfg.hasLocation && post.location && post.location.lat != null ) {
			props.location = [ 'geo:' + post.location.lat + ',' + post.location.lon ];
			if ( post.location.locality ) { props[ 'location-locality' ] = [ post.location.locality ]; }
			if ( post.location.country )  { props[ 'location-country' ]  = [ post.location.country ]; }
		}

		// Always sent, even when empty — an explicitly empty selection means
		// "this site only"; omitting the property would fall back to the
		// server's default of syndicating to every enabled platform.
		props[ 'syndicate-to' ] = post.syndicateTo.slice();

		// Declare an explicit publish status for normal posts. Without it the server
		// falls back to the inbound "Entries" service's post_status, so a "hold imports
		// as draft" preference would silently turn first-party composed posts into
		// drafts too. A private post carries visibility=private instead (its own
		// non-publish status), so don't force publish over it.
		if ( ! post.isPrivate ) {
			props[ 'post-status' ] = [ 'publish' ];
		}

		// Scheduling: a future `published` instant → WP makes a `future` (scheduled)
		// post. Syndication fires when it goes live (the server's transition hook),
		// not now.
		if ( post.scheduledAt ) {
			props.published = [ post.scheduledAt ];
		}

		return { type: [ 'h-entry' ], properties: props };
	}

	// Upload any media blob (photo / story video / poster) to the WP REST media
	// endpoint (NOP.mediaUrl = wp/v2/media). The 201 response BODY is the
	// attachment object — read its `source_url` (the real file URL). Do NOT use
	// the Location header here: on the core media endpoint that's the REST
	// resource URL (…/wp-json/wp/v2/media/<id>), which the server can't sideload.
	async function uploadMedia( blob, name, type ) {
		if ( /^image\/jpe?g$/i.test( type || '' ) ) { blob = await shrinkJpeg( blob ); }
		var res = await fetch( NOP.mediaUrl, {
			method:  'POST',
			headers: {
				'X-WP-Nonce':          nonce,
				'Content-Disposition': 'attachment; filename="' + ( name || 'upload' ) + '"',
				'Content-Type':        type || 'application/octet-stream',
			},
			body: blob,
		} );
		if ( ! res.ok ) {
			var err = await res.json().catch( function () { return {}; } );
			throw new Error( err.message || sprintf( __( 'Upload failed (%s)' ), res.status ) );
		}
		var body = await res.json().catch( function () { return {}; } );
		return { source_url: body.source_url || '' };
	}

	// A phone photo is 5–9 MB at full size and the site keeps 2560px at most, so it
	// is shrunk here before it goes (5–10× less to send). The original's EXIF block
	// rides along, its orientation reset since the pixels are now upright, so the
	// server still reads camera, lens, exposure and location (Media\Photo_Metadata),
	// then takes it out of the file. Anything unexpected sends the original instead.
	var MAX_EDGE = 2560;
	async function shrinkJpeg( blob ) {
		if ( ! window.createImageBitmap ) { return blob; }
		try {
			var bmp   = await createImageBitmap( blob, { imageOrientation: 'from-image' } );
			var scale = MAX_EDGE / Math.max( bmp.width, bmp.height );
			if ( scale >= 1 ) { bmp.close(); return blob; }
			var c = document.createElement( 'canvas' );
			c.width  = Math.round( bmp.width * scale );
			c.height = Math.round( bmp.height * scale );
			var ctx = c.getContext( '2d', { colorSpace: 'display-p3' } ) || c.getContext( '2d' );
			ctx.imageSmoothingQuality = 'high';
			ctx.drawImage( bmp, 0, 0, c.width, c.height );
			bmp.close();
			var small = await new Promise( function ( r ) { c.toBlob( r, 'image/jpeg', 0.9 ); } );
			if ( ! small ) { return blob; }
			var exif = exifUpright( new Uint8Array( await blob.arrayBuffer() ) );
			var out  = exif ? new Blob( [ small.slice( 0, 2 ), exif, small.slice( 2 ) ], { type: 'image/jpeg' } ) : small;
			return out.size < blob.size ? out : blob;
		} catch ( e ) {
			return blob;
		}
	}

	// The JPEG's EXIF segment (APP1 "Exif"), copied, with IFD0's Orientation set to 1.
	function exifUpright( b ) {
		if ( b[0] !== 0xFF || b[1] !== 0xD8 ) { return null; }
		for ( var p = 2; p + 10 < b.length && b[ p ] === 0xFF; p += 2 + ( ( b[ p + 2 ] << 8 ) | b[ p + 3 ] ) ) {
			var marker = b[ p + 1 ];
			if ( marker === 0xDA ) { return null; }
			if ( marker === 0xE1 && String.fromCharCode( b[ p + 4 ], b[ p + 5 ], b[ p + 6 ], b[ p + 7 ] ) === 'Exif' ) {
				var seg = b.slice( p, p + 2 + ( ( b[ p + 2 ] << 8 ) | b[ p + 3 ] ) );
				var dv  = new DataView( seg.buffer );
				var le  = seg[10] === 0x49; // "II" little-endian, "MM" big
				var ifd = 10 + dv.getUint32( 14, le );
				for ( var i = 0, n = dv.getUint16( ifd, le ); i < n; i++ ) {
					if ( dv.getUint16( ifd + 2 + i * 12, le ) === 0x0112 ) { dv.setUint16( ifd + 2 + i * 12 + 8, 1, le ); }
				}
				return seg;
			}
		}
		return null;
	}

	// ── Offline queue (IndexedDB) + replay ───────────────────────────────────────
	// When offline, a post is stored whole (incl. photo blobs) and replayed when the
	// app is next open and back online. iOS Safari has no Background Sync, so replay
	// is page-driven: on the `online` event and on launch.
	var DB_NAME = 'nop_post_queue', STORE = 'posts', DRAFTS = 'drafts', replaying = false;

	function qOpen() {
		var d = Promise.withResolvers();
		// v2 adds the `drafts` store alongside the offline `posts` queue. The guarded
		// creates keep both an existing v1 install and a fresh one working.
		var req = indexedDB.open( DB_NAME, 2 );
		req.onupgradeneeded = function () {
			var db = req.result;
			if ( ! db.objectStoreNames.contains( STORE ) )  { db.createObjectStore( STORE,  { keyPath: 'id' } ); }
			if ( ! db.objectStoreNames.contains( DRAFTS ) ) { db.createObjectStore( DRAFTS, { keyPath: 'id' } ); }
		};
		req.onsuccess = function () { d.resolve( req.result ); };
		req.onerror   = function () { d.reject( req.error ); };
		return d.promise;
	}

	// Drafts CRUD — the same single object-per-id shape as the queue, in its own store.
	function dPut( draft ) {
		var d = Promise.withResolvers();
		qOpen().then( function ( db ) {
			var tx = db.transaction( DRAFTS, 'readwrite' ); tx.objectStore( DRAFTS ).put( draft );
			tx.oncomplete = function () { d.resolve(); }; tx.onerror = function () { d.reject( tx.error ); };
		}, d.reject );
		return d.promise;
	}
	function dAll() {
		var d = Promise.withResolvers();
		qOpen().then( function ( db ) {
			var out = [], cur = db.transaction( DRAFTS, 'readonly' ).objectStore( DRAFTS ).openCursor();
			cur.onsuccess = function ( e ) { var c = e.target.result; if ( c ) { out.push( c.value ); c.continue(); } else { d.resolve( out ); } };
			cur.onerror = function () { d.resolve( [] ); };
		}, function () { d.resolve( [] ); } );
		return d.promise;
	}
	function dGet( id ) {
		var d = Promise.withResolvers();
		qOpen().then( function ( db ) {
			var r = db.transaction( DRAFTS, 'readonly' ).objectStore( DRAFTS ).get( id );
			r.onsuccess = function () { d.resolve( r.result || null ); }; r.onerror = function () { d.resolve( null ); };
		}, function () { d.resolve( null ); } );
		return d.promise;
	}
	function dDelete( id ) {
		var d = Promise.withResolvers();
		qOpen().then( function ( db ) {
			var tx = db.transaction( DRAFTS, 'readwrite' ); tx.objectStore( DRAFTS ).delete( id );
			tx.oncomplete = function () { d.resolve(); }; tx.onerror = function () { d.resolve(); };
		}, function () { d.resolve(); } );
		return d.promise;
	}
	function qAdd( post ) {
		var d = Promise.withResolvers();
		qOpen().then( function ( db ) {
			var tx = db.transaction( STORE, 'readwrite' ); tx.objectStore( STORE ).put( post );
			tx.oncomplete = function () { d.resolve(); }; tx.onerror = function () { d.reject( tx.error ); };
		}, d.reject );
		return d.promise;
	}
	function qAll() {
		var d = Promise.withResolvers();
		qOpen().then( function ( db ) {
			var out = [], cur = db.transaction( STORE, 'readonly' ).objectStore( STORE ).openCursor();
			cur.onsuccess = function ( e ) { var c = e.target.result; if ( c ) { out.push( c.value ); c.continue(); } else { d.resolve( out ); } };
			cur.onerror = function () { d.reject( cur.error ); };
		}, d.reject );
		return d.promise;
	}
	function qDelete( id ) {
		var d = Promise.withResolvers();
		qOpen().then( function ( db ) {
			var tx = db.transaction( STORE, 'readwrite' ); tx.objectStore( STORE ).delete( id );
			tx.oncomplete = function () { d.resolve(); }; tx.onerror = function () { d.resolve(); };
		}, d.reject );
		return d.promise;
	}
	// Count without loading the stored blobs into memory.
	function qCount() {
		var d = Promise.withResolvers();
		qOpen().then( function ( db ) {
			var r = db.transaction( STORE, 'readonly' ).objectStore( STORE ).count();
			r.onsuccess = function () { d.resolve( r.result ); }; r.onerror = function () { d.resolve( 0 ); };
		}, d.reject );
		return d.promise;
	}

	// Reflect the pending count in the ticker's "Queue: N" item. Rebuild only when
	// the item appears/disappears (0↔N); otherwise just swap the number in place.
	function setQueueCount( n ) {
		var toggled = ( n > 0 ) !== ( queueCount > 0 );
		queueCount = n;
		if ( toggled ) { renderTicker(); }
		else if ( n > 0 ) { setTk( 'tk-queue', 'Queue: ' + n ); }
		// Mirror the count on the home-screen app icon (iOS 16.4+, Android, desktop).
		if ( 'setAppBadge' in navigator ) {
			if ( n > 0 ) { navigator.setAppBadge( n ).catch( function () {} ); }
			else if ( navigator.clearAppBadge ) { navigator.clearAppBadge().catch( function () {} ); }
		}
	}
	function refreshQueueCount() {
		if ( ! window.indexedDB ) { return Promise.resolve(); }
		return qCount().then( setQueueCount ).catch( function () {} );
	}

	function refreshNonce() {
		return fetch( NOP.nonceUrl, { credentials: 'same-origin' } )
			.then( function ( r ) { return r.ok ? r.json() : null; } )
			.then( function ( d ) { if ( d && d.nonce ) { nonce = d.nonce; } } )
			.catch( function () {} );
	}

	async function queueAndAck( post ) {
		try { await qAdd( post ); }
		catch ( e ) { showView( 'compose' ); showToast( sprintf( __( "Couldn't save offline: %s" ), e.message ), 'error' ); return; }
		setQueueCount( queueCount + 1 );        // show "Queue: N" in the ticker
		recordKindUse( post.type );
		resetForm();
		if ( navigator.onLine ) {
			// Online, but the send threw (timed out / dropped request). Don't imply it
			// published — it's saved to the queue so nothing is lost, and we retry now.
			showToast( __( "Couldn't reach the server — saved and retrying…" ), 'info' );
			replayQueue();
		} else {
			showToast( __( 'Saved — will post when you’re back online.' ), 'info' );
		}
	}

	async function replayQueue() {
		if ( replaying || ! window.indexedDB || ! navigator.onLine ) { return; }
		replaying = true;
		try {
			var items = await qAll();
			if ( ! items.length ) { return; }
			await refreshNonce();                       // the page nonce may have expired
			for ( var i = 0; i < items.length; i++ ) {
				try {
					var result = await sendPost( items[ i ], null );
					await qDelete( items[ i ].id );       // delete right after the 201 — minimise the double-post window
					queueCount   = Math.max( 0, queueCount - 1 );
					postsToday  += 1;
					lastPostTs   = Math.floor( Date.now() / 1000 );
					renderTicker();
					showToast( __( 'Queued post published.' ), 'info' );
				} catch ( e ) {
					if ( ! navigator.onLine || e instanceof TypeError ) { break; }  // still offline — keep the queue intact
					showToast( sprintf( __( 'A queued post failed: %s' ), e.message ), 'error' );       // server error — stop, leave it for inspection
					break;
				}
			}
		} catch ( e ) {} finally { replaying = false; refreshQueueCount(); }
	}

	// Ask the browser not to evict the queue under storage pressure (best-effort).
	if ( navigator.storage && navigator.storage.persist ) { navigator.storage.persist().catch( function () {} ); }

	window.addEventListener( 'online', replayQueue );
	// Raise/drop the LOG "Offline" chip the moment connectivity flips.
	window.addEventListener( 'online',  renderTicker );
	window.addEventListener( 'offline', renderTicker );
	replayQueue();           // flush anything stored from a previous, offline session
	refreshQueueCount();     // and surface the count if we're offline with posts waiting

	// ── Success ───────────────────────────────────────────────────────────────

	// ── Delivery receipts ─────────────────────────────────────────────────────
	// The syndication journal is written at queue time, so entries exist by the
	// time the success view shows; each network flips pending → sent/failed as
	// its cron target runs. Poll briefly with backoff, then hand off to the Sent
	// view — delivery routinely runs a minute or two behind publish (WP-cron
	// won't spawn twice inside its 60s lock), which is far longer than anyone
	// should be asked to watch a success screen.
	var DELIVERY_POLLS = [ 800, 1500, 2500, 4000, 6000, 9000, 13000 ];

	// One network's row, shared by the success receipts and the Sent view so the
	// two never drift. `withRetry` arms the failed state with a retry button.
	function deliveryRow( it, postId, withRetry ) {
		var label = escHtml( it.label || it.slug );
		// The glyph is the visual state; the words are what assistive tech hears.
		function mark( glyph, state ) { return '<span aria-hidden="true"> ' + glyph + '</span><span class="sr-only"> — ' + escHtml( state ) + '</span>'; }
		// The network's reason, one tap away — a title tooltip never reaches a phone
		// or a screen reader.
		function why( err ) {
			return err ? '<details class="delivery__why"><summary>' + escHtml( __( 'Why?' ) ) + '</summary><span>' + escHtml( err ) + '</span></details>' : '';
		}
		if ( it.state === 'sent' ) {
			return it.url
				? '<li class="delivery__row is-sent"><a href="' + escHtml( it.url ) + '" target="_blank" rel="noopener noreferrer">' + label + ' ↗<span class="sr-only"> ' + escHtml( __( '(opens in a new tab)' ) ) + '</span></a></li>'
				: '<li class="delivery__row is-sent">' + label + mark( '✓', __( 'sent' ) ) + '</li>';
		}
		if ( it.state === 'failed' ) {
			return '<li class="delivery__row is-failed">' + label + mark( '✗', __( 'failed' ) )
				+ ( withRetry
					? '<button type="button" class="delivery__retry" data-post="' + escHtml( postId )
						+ '" data-target="' + escHtml( it.slug ) + '">↻<span class="sr-only"> ' + escHtml( sprintf( __( 'Retry %s' ), it.label || it.slug ) ) + '</span></button>'
					: '' )
				+ why( it.error )
				+ '</li>';
		}
		// 'skipped' is a decision, not a wait (a backdated post never queues), so
		// it must not sit there looking like it's still going.
		if ( it.state === 'skipped' ) {
			return '<li class="delivery__row is-skipped"><s>' + label + '</s>' + mark( '–', __( 'skipped' ) ) + why( it.error ) + '</li>';
		}
		return '<li class="delivery__row is-pending">' + label + '<span aria-hidden="true">…</span><span class="sr-only"> — ' + escHtml( __( 'sending' ) ) + '</span></li>';
	}

	function renderDelivery( items ) {
		var box = document.getElementById( 'successDelivery' );
		if ( ! items.length ) { box.hidden = true; box.innerHTML = ''; return false; }
		box.innerHTML = items.map( function ( it ) { return deliveryRow( it, 0, false ); } ).join( '' );
		box.hidden = false;
		return items.some( function ( it ) { return it.state === 'pending'; } );
	}

	function watchDelivery( postId ) {
		var box     = document.getElementById( 'successDelivery' );
		var handoff = document.getElementById( 'deliveryHandoff' );
		box.hidden = true;
		box.innerHTML = '';
		if ( handoff ) { handoff.hidden = true; }
		if ( ! postId || ! NOP.syndicationStatusUrl ) { return; }
		var step = 0;
		var poll = function () {
			// The author moved on ("Post another") — stop quietly.
			if ( document.getElementById( 'view-success' ).hidden ) { return; }
			fetch( NOP.syndicationStatusUrl + '?post_id=' + postId, { headers: { 'X-WP-Nonce': nonce } } )
				.then( function ( r ) { return r.ok ? r.json() : []; } )
				.then( function ( items ) {
					var waiting = renderDelivery( Array.isArray( items ) ? items : [] );
					step += 1;
					if ( waiting && step < DELIVERY_POLLS.length ) {
						setTimeout( poll, DELIVERY_POLLS[ step ] );
					} else if ( waiting && handoff ) {
						// Out of patience, not out of hope — point at where it lands.
						handoff.hidden = false;
					}
				} )
				.catch( function () {} );
		};
		setTimeout( poll, DELIVERY_POLLS[ 0 ] );
	}

	function showSuccess( permalink, editUrl, photoUrls, scheduledAt, receiptId ) {
		showView( 'success' );
		clearDraft();
		watchDelivery( receiptId || 0 );
		if ( receiptId ) { refreshSentCount(); }
		if ( navigator.vibrate ) navigator.vibrate( 10 );

		var streakEl = document.getElementById( 'successStreak' );
		if ( scheduledAt ) {
			// A scheduled post isn't live yet — show when it'll publish, and leave
			// today's streak + ticker untouched (nothing went out).
			streakEl.innerHTML = '<span class="success-streak__label">'
				+ escHtml( sprintf( __( 'Scheduled for %s' ), new Date( scheduledAt ).toLocaleString() ) ) + '</span>';
			streakEl.hidden = false;
		} else {
			var count = bumpStreak();
			if ( count > 0 ) {
				streakEl.innerHTML = '<span class="success-streak__num">' + ordinal( count ) + '</span>'
					+ '<span class="success-streak__label">' + escHtml( __( 'post today' ) ) + '</span>';
				streakEl.hidden = false;
			} else {
				streakEl.hidden = true;
			}
			// Keep the ticker's cadence + last-posted live as you post through the session.
			postsToday  += 1;
			lastPostTs   = Math.floor( Date.now() / 1000 );
			renderTicker();
		}

		document.getElementById( 'successPhotos' ).innerHTML = photoUrls.map( function (url) {
			return '<img src="' + escHtml( url ) + '" alt="">';
		} ).join( '' );

		var link = document.getElementById( 'successLink' );
		link.href = permalink; link.textContent = permalink;

		var editBtn = document.getElementById( 'editBtn' );
		editBtn.href = editUrl; editBtn.hidden = ! editUrl;

		var shareBtn = document.getElementById( 'shareBtn' );
		shareBtn.hidden = ! ( currentType === 'photo' && selectedFiles.length );
		shareBtn.onclick = async function () {
			if ( navigator.canShare && navigator.canShare( { files: selectedFiles } ) ) {
				try { await navigator.share( { files: selectedFiles } ); }
				catch ( e ) { if ( e.name !== 'AbortError' ) showToast( __( 'Share from your Photos app instead.' ), 'error' ); }
			} else {
				showToast( __( "Web sharing isn't supported on this browser." ), 'info' );
			}
		};

		// Copy the permalink — the universal fallback where Web Share is absent
		// (desktop, most non-photo posts). Shown whenever there's a link to copy.
		var copyBtn = document.getElementById( 'copyLinkBtn' );
		if ( copyBtn ) {
			copyBtn.hidden = ! permalink;
			copyBtn.onclick = async function () {
				try { await navigator.clipboard.writeText( permalink ); showToast( __( 'Link copied' ) ); }
				catch ( e ) { showToast( __( "Couldn't copy — long-press the link above." ), 'error' ); }
			};
		}

		document.getElementById( 'anotherBtn' ).onclick = resetForm;
	}

	// Field wipe shared by the Clear button (in-form "start over") and the
	// post-success "Post another" flow. Resets everything the author can fill
	// — content, URL, photos, tags, event detail, the rotating note prompt —
	// but leaves the currently-selected kind, the serial, and the syndicator
	// tick state alone. The caller decides whether to also swap kind / bump
	// serial / change view.
	function clearFields() {
		selectedFiles = []; photoAlts = [];
		tagField.set( [] );
		altWarningDismissed = false;   // a fresh form is re-checked for missing alt
		contentInput.value = ''; urlInput.value = '';
		if ( quoteComment )   { quoteComment.value   = ''; }
		if ( citeAuthor )     { citeAuthor.value     = ''; }
		if ( quoteLink )      { quoteLink.value      = ''; }
		if ( privateCheck )   { privateCheck.checked = false; }
		if ( typeof clearStoryMedia === 'function' ) { clearStoryMedia(); }
		if ( eventName )      { eventName.value      = ''; }
		if ( eventStartDate ) { eventStartDate.value = ''; }
		if ( eventStartTime ) { eventStartTime.value = ''; }
		if ( eventLocation )  { eventLocation.value  = ''; }
		setEventPoster( '' );
		fetchedEventUrl = '';
		setEventStatus( '' );
		// RSVP response toggle back to its default — same wipe semantics as
		// every other field on the form.
		currentRsvp = 'yes';
		document.querySelectorAll( '.rsvp-btn' ).forEach( function ( b ) {
			var on = b.dataset.rsvp === currentRsvp;
			b.classList.toggle( 'is-active', on );
			b.setAttribute( 'aria-pressed', on ? 'true' : 'false' );
		} );
		thumbs.innerHTML = ''; altTexts.innerHTML = ''; photoInput.value = '';
		picker.querySelector( '.photo-picker__label' ).textContent = __( 'Add photos' );
		includeLocation = false;
		if ( locationCheck ) { locationCheck.checked = false; }
		updateLocationUI();
		// Scheduling resets to "post now".
		if ( scheduleCheck )  { scheduleCheck.checked = false; }
		if ( scheduleDate )   { scheduleDate.value = ''; }
		if ( scheduleTime )   { scheduleTime.value = ''; }
		if ( scheduleFields ) { scheduleFields.hidden = true; }
		updatePostLabel();
		activeDraftId = null;   // a cleared form is no longer editing a stored draft
		updateSpecimen();
		clearContextPreview();
		fetchedContextUrl = '';
		notePrompt = NOTE_PROMPTS[ Math.floor( Math.random() * NOTE_PROMPTS.length ) ];
		setPrompt( ( currentType === 'note' ) ? notePrompt : ( TYPE_CONFIG[ currentType ].contentPlaceholder || __( 'Write…' ) ) );
		autoGrowContent();
		growAllFields();
		updateCounter();
		updatePostBtn();
		clearDraft();
	}

	function resetForm() {
		pendingClientId = '';   // the queued copy carries its own id
		clearFields();
		matchMinute = '';
		loadMatch();            // the take just posted joins the list
		if ( nextSerial ) { setTk( 'tk-id', TK_ID_PRE + ( ++nextSerial ) ); }
		switchType( 'note' );
		showView( 'compose' );
	}

	// ── Helpers ───────────────────────────────────────────────────────────────

	// The compose control that led away (Post, Sent, Drafts) — focus returns to it
	// when the author comes back, so a keyboard or screen-reader user keeps their place.
	var viewOpener = null;
	function showView( name ) {
		var leaving = document.getElementById( 'view-compose' );
		if ( name !== 'compose' && ! leaving.hidden && leaving.contains( document.activeElement ) ) {
			viewOpener = document.activeElement;
		}
		function swap() {
			document.getElementById( 'view-compose'  ).hidden = name !== 'compose';
			document.getElementById( 'view-progress' ).hidden = name !== 'progress';
			document.getElementById( 'view-drafts'   ).hidden = name !== 'drafts';
			document.getElementById( 'view-sent'     ).hidden = name !== 'sent';
			document.getElementById( 'view-success'  ).hidden = name !== 'success';
			// Never leave focus on a control that just disappeared: land on the new
			// screen's heading, or back on the control that opened it.
			var target;
			if ( name === 'compose' ) {
				target = ( viewOpener && viewOpener.isConnected && viewOpener.offsetParent ) ? viewOpener : postBtn;
			} else {
				target = Array.prototype.find.call( document.querySelectorAll( '#view-' + name + ' [data-view-focus]' ), function ( el ) { return ! el.hidden; } );
			}
			if ( target ) { target.focus( { preventScroll: true } ); }
		}
		// Cross-fade the swap where supported (Safari 18.2+); hard-swap otherwise, and
		// when the visitor prefers reduced motion — skipping the transition is cleaner
		// than overriding the UA's ::view-transition pseudo-elements.
		if ( document.startViewTransition && ! prefersReduce.matches ) {
			document.startViewTransition( swap );
		} else {
			swap();
		}
	}

	function setProgress( message, fraction ) {
		document.getElementById( 'progressStatus' ).textContent = message;
		var fill = document.getElementById( 'progressFill' );
		fill.style.width = Math.round( fraction * 100 ) + '%';
		fill.parentElement.setAttribute( 'aria-valuenow', Math.round( fraction * 100 ) );
	}

	function delay( ms ) { return new Promise( function (resolve) { setTimeout( resolve, ms ); } ); }

	// The send-undo grace window. Shows a countdown with an Undo control on the
	// progress view; resolves true if the author pulls it back, false once the
	// window elapses (then the real send begins). The progress bar fills as the
	// seconds run out so the wait reads as a deliberate hold, not a stall.
	var GRACE_SECS = 5;
	function gracePeriod() {
		return new Promise( function ( resolve ) {
			var undoBtn = document.getElementById( 'progressUndo' );
			var secs    = GRACE_SECS;
			var tick, timer;
			function finish( cancelled ) {
				clearInterval( tick ); clearTimeout( timer );
				if ( undoBtn ) {
					var hadFocus = document.activeElement === undoBtn;
					undoBtn.hidden = true; undoBtn.onclick = null;
					if ( hadFocus && ! cancelled ) { document.getElementById( 'progressStatus' ).focus(); }
				}
				resolve( cancelled );
			}
			// No countdown UI (older browsers) → resolve immediately, don't block posting.
			if ( ! undoBtn ) { resolve( false ); return; }
			undoBtn.hidden  = false;
			undoBtn.onclick = function () { finish( true ); };
			undoBtn.focus();   // the one thing worth doing in the next five seconds
			setProgress( sprintf( __( 'Posting in %s…' ), secs ), 0 );
			tick = setInterval( function () {
				secs -= 1;
				if ( secs > 0 ) { setProgress( sprintf( __( 'Posting in %s…' ), secs ), ( GRACE_SECS - secs ) / GRACE_SECS ); }
			}, 1000 );
			timer = setTimeout( function () { finish( false ); }, GRACE_SECS * 1000 );
		} );
	}

	// The one escaper — text and double-quoted attribute values alike.
	function escHtml( str ) {
		return String( str )
			.replace( /&/g, '&amp;' ).replace( /</g, '&lt;' )
			.replace( />/g, '&gt;' ).replace( /"/g, '&quot;' );
	}

	// ── Draft persistence ──────────────────────────────────────────────────────

	function saveDraft() {
		if ( restoring ) return;
		try {
			localStorage.setItem( DRAFT_KEY, JSON.stringify( {
				type:    currentType,
				content: contentInput.value,
				url:     urlInput.value,
				quoteComment: quoteComment ? quoteComment.value : '',
				cite:    citeAuthor ? citeAuthor.value : '',
				quoteLink: quoteLink ? quoteLink.value : '',
				isPrivate: !! ( privateCheck && privateCheck.checked ),
				tags:    tagField.get(),
				rsvp:    currentRsvp,
				location: includeLocation,
				event:   {
					name:     eventName ? eventName.value : '',
					start:    joinEventDt( eventStartDate, eventStartTime ),
					location: eventLocation ? eventLocation.value : '',
					image:    eventImage ? eventImage.value : '',
				},
				schedule: {
					on:   !! ( scheduleCheck && scheduleCheck.checked ),
					date: scheduleDate ? scheduleDate.value : '',
					time: scheduleTime ? scheduleTime.value : '',
				},
			} ) );
		} catch ( e ) {}
	}
	// Keystroke path uses the debounced save (discrete actions still call saveDraft).
	var saveDraftSoon = debounce( saveDraft, 400 );

	function loadDraft() {
		var raw;
		try { raw = localStorage.getItem( DRAFT_KEY ); } catch ( e ) { return; }
		if ( ! raw ) return;
		var d;
		try { d = JSON.parse( raw ); } catch ( e ) { return; }
		if ( ! d ) return;
		restoring = true;
		if ( d.type && TYPE_CONFIG[ d.type ] ) switchType( d.type );
		if ( typeof d.content === 'string' ) contentInput.value = d.content;
		if ( typeof d.url === 'string' ) urlInput.value = d.url;
		if ( quoteComment && typeof d.quoteComment === 'string' ) quoteComment.value = d.quoteComment;
		if ( citeAuthor && typeof d.cite === 'string' ) citeAuthor.value = d.cite;
		if ( quoteLink && typeof d.quoteLink === 'string' ) quoteLink.value = d.quoteLink;
		if ( privateCheck ) { privateCheck.checked = !! d.isPrivate; }
		if ( Array.isArray( d.tags ) ) { tagField.set( d.tags ); }
		if ( d.rsvp ) {
			currentRsvp = d.rsvp;
			document.querySelectorAll( '.rsvp-btn' ).forEach( function (b) {
				var on = b.dataset.rsvp === currentRsvp;
				b.classList.toggle( 'is-active', on );
				b.setAttribute( 'aria-pressed', on ? 'true' : 'false' );
			} );
		}
		includeLocation = !! d.location;
		if ( locationCheck ) { locationCheck.checked = includeLocation; }
		if ( includeLocation ) { loadNow( true ); }
		updateLocationUI();
		if ( d.event ) {
			if ( eventName )     { eventName.value     = d.event.name     || ''; }
			splitEventDt( eventStartDate, eventStartTime, d.event.start );
			if ( eventLocation ) { eventLocation.value = d.event.location || ''; }
			setEventPoster( d.event.image || '' );
			// Treat a restored URL as already fetched so reopening a draft doesn't
			// re-hit the endpoint and clobber restored edits.
			if ( typeof d.url === 'string' ) { fetchedEventUrl = d.url.trim(); }
		}
		if ( d.schedule && scheduleCheck ) {
			scheduleCheck.checked = !! d.schedule.on;
			if ( scheduleDate ) { scheduleDate.value = d.schedule.date || ''; }
			if ( scheduleTime ) { scheduleTime.value = d.schedule.time || ''; }
			if ( scheduleFields ) { scheduleFields.hidden = ! scheduleCheck.checked; }
		}
		restoring = false;
		updateSpecimen();
		updateCounter();
		updatePostBtn();
		updatePostLabel();
		growAllFields();
		saveDraft();
	}

	// Rehydrate the form from an in-memory snapshot (Undo a Clear). Mirrors loadDraft
	// but works from a post object, so it can also bring back the photo/story blobs
	// the localStorage draft never keeps. clearFields leaves the syndicator ticks
	// alone, so neither does this.
	function restoreSnapshot( p ) {
		if ( ! p ) { return; }
		restoring = true;
		// A draft of a kind no longer in the composer (e.g. a legacy 'article')
		// would deref TYPE_CONFIG[p.type] below and throw; fall back to note, the
		// same coercion sourceToPost applies to server drafts.
		if ( ! p.type || ! TYPE_CONFIG[ p.type ] ) { p.type = 'note'; }
		switchType( p.type );
		contentInput.value = p.content || '';
		urlInput.value     = p.url || '';
		if ( quoteComment ) { quoteComment.value = p.quoteComment || ''; }
		if ( citeAuthor )   { citeAuthor.value   = p.cite || ''; }
		if ( quoteLink )    { quoteLink.value    = p.quoteLink || ''; }
		if ( privateCheck ) { privateCheck.checked = !! p.isPrivate; }
		tagField.set( Array.isArray( p.tags ) ? p.tags : [] );
		currentRsvp = p.rsvp || 'yes';
		document.querySelectorAll( '.rsvp-btn' ).forEach( function ( b ) {
			var on = b.dataset.rsvp === currentRsvp;
			b.classList.toggle( 'is-active', on );
			b.setAttribute( 'aria-pressed', on ? 'true' : 'false' );
		} );
		if ( p.event ) {
			if ( eventName )     { eventName.value     = p.event.name     || ''; }
			splitEventDt( eventStartDate, eventStartTime, p.event.start );
			if ( eventLocation ) { eventLocation.value = p.event.location || ''; }
			setEventPoster( p.event.image || '' );
		}
		fetchedEventUrl = p.url ? p.url.trim() : '';
		// Reseat the geotag coords + place so the toggle reads the resolved spot back.
		includeLocation = !! ( p.location && p.location.lat != null );
		if ( p.location && p.location.lat != null ) {
			geoLat = p.location.lat; geoLon = p.location.lon;
			geoLocality = p.location.locality || ''; geoCountry = p.location.country || '';
		}
		if ( locationCheck ) { locationCheck.checked = includeLocation; }
		if ( includeLocation ) { loadNow( true ); }
		updateLocationUI();
		// Photos / story media — the snapshot's blobs ARE the original File objects.
		selectedFiles = []; photoAlts = [];
		if ( TYPE_CONFIG[ p.type ].hasPhoto && p.files && p.files.length ) {
			selectedFiles = p.files.map( function ( f ) { return f.blob; } );
			photoAlts     = p.files.map( function ( f ) { return f.alt || ''; } );
		}
		renderThumbs();
		if ( TYPE_CONFIG[ p.type ].hasStoryMedia ) {
			if ( p.video && p.video.blob )    { setStoryVideo( p.video.blob ); }
			else if ( p.files && p.files[0] ) {
				setStoryPhoto( p.files[0].blob );
				if ( storyAlt ) { storyAlt.value = p.files[0].alt || ''; syncStoryAlt(); }
			}
		}
		if ( scheduleCheck ) {
			if ( p.scheduledAt ) {
				var sd = new Date( p.scheduledAt );
				scheduleCheck.checked = true;
				if ( scheduleDate ) { scheduleDate.value = sd.getFullYear() + '-' + pad2( sd.getMonth() + 1 ) + '-' + pad2( sd.getDate() ); }
				if ( scheduleTime ) { scheduleTime.value = pad2( sd.getHours() ) + ':' + pad2( sd.getMinutes() ); }
			} else {
				scheduleCheck.checked = false;
				if ( scheduleDate ) { scheduleDate.value = ''; }
				if ( scheduleTime ) { scheduleTime.value = ''; }
			}
			if ( scheduleFields ) { scheduleFields.hidden = ! scheduleCheck.checked; }
		}
		restoring = false;
		updateSpecimen();
		updateCounter();
		updatePostBtn();
		updatePostLabel();
		growAllFields();
		saveDraft();
	}

	function clearDraft() { try { localStorage.removeItem( DRAFT_KEY ); } catch ( e ) {} }

	// ── Drafts (hybrid: local IndexedDB, full fidelity + a server WP-draft mirror) ─
	var activeDraftId = null;   // the stored draft currently loaded in the form, or null

	// A text-only Micropub draft payload — photos stay in the local copy until publish.
	function draftPayload( post ) {
		var pl = buildPayload( post, [], {} );
		pl.properties[ 'post-status' ] = [ 'draft' ];
		delete pl.properties.published;
		delete pl.properties[ 'syndicate-to' ];
		return pl;
	}
	function mpFetch( body ) {
		return fetch( NOP.micropubUrl, {
			method:  'POST',
			headers: { 'X-WP-Nonce': nonce, 'Content-Type': 'application/json' },
			body:    JSON.stringify( body ),
		} );
	}

	// Save the current composition as a draft: the FULL snapshot locally (offline,
	// keeps photo blobs), then mirror its text to a server WP draft so it appears on
	// other devices. The local copy is the source of truth for editing.
	async function saveCurrentDraft() {
		if ( ! window.indexedDB ) { showToast( __( "Drafts aren't supported here." ), 'error' ); return; }
		if ( ! hasFormContent() ) { showToast( __( 'Nothing to save yet.' ), 'info' ); return; }
		var post     = formToPost();
		var existing = activeDraftId ? await dGet( activeDraftId ) : null;
		post.id        = activeDraftId || post.id;
		post.savedAt   = Date.now();
		post.serverUrl = ( existing && existing.serverUrl ) || '';
		try { await dPut( post ); } catch ( e ) { showToast( __( "Couldn't save the draft." ), 'error' ); return; }
		activeDraftId = post.id;
		clearDraft();                       // the rolling autosave slot becomes this stored draft
		showToast( __( 'Draft saved.' ), 'info' );
		refreshDraftsCount();
		if ( navigator.onLine ) {           // server mirror — best-effort; the local copy is safe
			try {
				if ( ! post.serverUrl ) {
					var res = await mpFetch( draftPayload( post ) );
					if ( res.status === 201 ) { post.serverUrl = res.headers.get( 'Location' ) || ''; await dPut( post ); }
				} else {
					await mpFetch( { action: 'update', url: post.serverUrl, replace: { content: [ post.content || '' ] } } );
				}
			} catch ( e ) {}
		}
	}

	// After a draft is published, drop it locally and trash its server mirror.
	async function clearActiveDraft() {
		if ( ! activeDraftId ) { return; }
		var d = await dGet( activeDraftId );
		await dDelete( activeDraftId );
		if ( d && d.serverUrl && navigator.onLine ) { try { await mpFetch( { action: 'delete', url: d.serverUrl } ); } catch ( e ) {} }
		activeDraftId = null;
		refreshDraftsCount();
	}

	function refreshDraftsCount() {
		if ( ! window.indexedDB || ! draftsCount ) { return Promise.resolve(); }
		return dAll().then( function ( list ) {
			// Match the drawer: count only composer-authorable kinds (see listAllDrafts).
			var n = list.filter( function ( d ) { return !! TYPE_CONFIG[ d.type || 'note' ]; } ).length;
			draftsCount.textContent = n ? String( n ) : '';
			draftsCount.hidden = ! n;
		} ).catch( function () {} );
	}

	// Local drafts ∪ server-only drafts (made on another device). Local wins per serverUrl.
	async function listAllDrafts() {
		var local = [];
		try { local = await dAll(); } catch ( e ) {}
		var seen = {}, rows = local.map( function ( d ) {
			if ( d.serverUrl ) { seen[ d.serverUrl ] = true; }
			return { id: d.id, serverUrl: d.serverUrl || '', local: true, type: d.type || 'note',
				title: ( d.content || d.url || ( d.event && d.event.name ) || '' ).slice( 0, 80 ), when: d.savedAt || 0 };
		} );
		if ( navigator.onLine && NOP.draftsUrl ) {
			try {
				var res = await fetch( NOP.draftsUrl, { headers: { 'X-WP-Nonce': nonce } } );
				if ( res.ok ) {
					( ( await res.json() ).drafts || [] ).forEach( function ( s ) {
						if ( s.status === 'draft' && ! seen[ s.url ] ) {
							rows.push( { id: '', serverUrl: s.url, local: false, type: s.kind || '', title: ( s.title || s.excerpt || '' ).slice( 0, 80 ), when: 0 } );
						}
					} );
				}
			} catch ( e ) {}
		}
		// Only surface drafts this composer can actually reopen. The /drafts endpoint
		// returns every post-type draft (block-editor articles, checkins, etc.), but a
		// kind not in TYPE_CONFIG could only reopen by degrading to a note — so hide it
		// here rather than mislead. Kindless server drafts (type '') fall out the same way.
		rows = rows.filter( function ( r ) { return !! TYPE_CONFIG[ r.type ]; } );
		rows.sort( function ( a, b ) { return ( b.when || 0 ) - ( a.when || 0 ); } );
		return rows;
	}

	function renderDraftsList( rows ) {
		if ( ! draftsList ) { return; }
		if ( ! rows.length ) { draftsList.innerHTML = '<p class="drafts-view__empty">' + escHtml( __( 'No drafts yet.' ) ) + '</p>'; return; }
		draftsList.innerHTML = rows.map( function ( r ) {
			return '<div class="draft-row" data-id="' + escHtml( r.id ) + '" data-url="' + escHtml( r.serverUrl ) + '" data-kind="' + escHtml( r.type ) + '">'
				+ '<button type="button" class="draft-row__open">'
				+ '<span class="draft-row__kind">' + escHtml( kindName( r.type ) ) + ( r.local ? '' : ' ·' ) + '</span>'
				+ '<span class="draft-row__title">' + escHtml( r.title || __( '(untitled)' ) ) + '</span>'
				+ '</button>'
				+ '<button type="button" class="draft-row__delete" aria-label="' + escHtml( sprintf( __( 'Delete draft: %s' ), r.title || __( '(untitled)' ) ) ) + '">&times;</button>'
				+ '</div>';
		} ).join( '' );
	}

	async function openDrafts() {
		if ( ! draftsList ) { return; }
		draftsList.innerHTML = '<p class="drafts-view__empty">' + escHtml( __( 'Loading…' ) ) + '</p>';
		showView( 'drafts' );
		renderDraftsList( await listAllDrafts() );
	}
	function closeDrafts() { showView( 'compose' ); }

	// ── Sent ──────────────────────────────────────────────────────────────────
	// Where delivery lives once the success screen has moved on. Syndication runs
	// on cron — a minute or two behind publish — so the post is away long before
	// the networks confirm. This screen holds that truth for the last 20 posts,
	// and is the one place a failed network can be sent again.

	var sentTimer = 0;

	function targetsIn( rows, states ) {
		return rows.filter( function ( r ) {
			return ( r.targets || [] ).some( function ( t ) { return states.indexOf( t.state ) !== -1; } );
		} ).length;
	}

	function setSentBadge( n ) {
		if ( ! sentCount ) { return; }
		sentCount.textContent = n ? String( n ) : '';
		sentCount.hidden = ! n;
	}

	function fetchSent() {
		if ( ! NOP.syndicationSentUrl ) { return Promise.resolve( [] ); }
		return fetch( NOP.syndicationSentUrl, { headers: { 'X-WP-Nonce': nonce } } )
			.then( function ( r ) { return r.ok ? r.json() : []; } )
			.then( function ( rows ) { return Array.isArray( rows ) ? rows : []; } )
			.catch( function () { return []; } );
	}

	// The rail's mark, when the sprite carries one for this kind. Kinds with no
	// mark (exercise has its own icon block; flight has none) print their name
	// instead, so the column is never empty.
	// A kind's display name — the (translated) label on its tile, else the slug.
	function kindName( kind ) {
		var lbl = /^[a-z-]+$/.test( kind || '' ) && document.querySelector( '.type-btn[data-type="' + kind + '"] .type-btn__label' );
		return lbl ? lbl.textContent : ( kind || __( 'post' ) );
	}
	function kindMark( kind ) {
		if ( kind && document.getElementById( 'nop-kind-' + kind ) ) {
			return '<svg class="sent-row__icon" viewBox="0 0 256 256" aria-hidden="true" focusable="false">'
				+ '<use href="#nop-kind-' + escHtml( kind ) + '"/></svg>';
		}
		return '<span class="sent-row__kind">' + escHtml( kindName( kind ) ) + '</span>';
	}

	function renderSentList( rows ) {
		if ( ! sentList ) { return; }
		if ( ! rows.length ) { sentList.innerHTML = '<p class="drafts-view__empty">' + escHtml( __( 'Nothing sent yet.' ) ) + '</p>'; return; }
		sentList.innerHTML = rows.map( function ( r ) {
			// post_date_gmt arrives as "Y-m-d H:i:s" — make it a real UTC instant
			// before handing it to the ticker's relative-time formatter.
			var when  = Date.parse( String( r.published_gmt || '' ).replace( ' ', 'T' ) + 'Z' );
			var ago   = isNaN( when ) ? '' : tkAgo( Math.floor( when / 1000 ) );
			// The rail is one icon wide, so it carries "11w", not "11w ago" —
			// the full phrase rides in the link's accessible name instead.
			var stamp = ago.replace( / ?ago$/, '' );
			var kind  = ( r.kind || '' ).toLowerCase();
			// The rail duplicates what the link already announces, so it's hidden
			// from assistive tech and the kind + age ride inside the link's name.
			return '<div class="sent-row">'
				+ '<div class="sent-row__rail" aria-hidden="true">'
				+ kindMark( kind )
				+ ( stamp ? '<span class="sent-row__when">' + escHtml( stamp ) + '</span>' : '' )
				+ '</div>'
				+ '<a class="sent-row__title" href="' + escHtml( r.url ) + '" target="_blank" rel="noopener noreferrer">'
				+ escHtml( r.title || __( '(untitled)' ) )
				+ '<span class="sr-only"> — ' + escHtml( kindName( kind ) ) + ( ago ? ', ' + escHtml( ago ) : '' ) + '</span>'
				+ '</a>'
				+ '<ul class="delivery">'
				+ ( r.targets || [] ).map( function ( t ) { return deliveryRow( t, r.id, true ); } ).join( '' )
				+ '</ul></div>';
		} ).join( '' );
	}

	function refreshSent() {
		return fetchSent().then( function ( rows ) {
			renderSentList( rows );
			setSentBadge( targetsIn( rows, [ 'pending', 'failed' ] ) );
			// Keep watching only while something can still change on its own, and
			// only while the view is actually on screen. A failed row waits for a tap.
			clearTimeout( sentTimer );
			if ( targetsIn( rows, [ 'pending' ] ) && ! document.getElementById( 'view-sent' ).hidden ) {
				sentTimer = setTimeout( refreshSent, 10000 );
			}
		} );
	}

	// Badge-only refresh — the docket has to show there's something to look at
	// without the view ever being opened.
	function refreshSentCount() {
		return fetchSent().then( function ( rows ) { setSentBadge( targetsIn( rows, [ 'pending', 'failed' ] ) ); } );
	}

	function openSent() {
		if ( ! sentList ) { return; }
		sentList.innerHTML = '<p class="drafts-view__empty">' + escHtml( __( 'Loading…' ) ) + '</p>';
		showView( 'sent' );
		refreshSent();
	}
	function closeSent() { clearTimeout( sentTimer ); showView( 'compose' ); }

	if ( sentList ) {
		sentList.addEventListener( 'click', function ( e ) {
			var btn = e.target.closest( '.delivery__retry' );
			if ( ! btn || ! NOP.syndicationRetryUrl ) { return; }
			btn.disabled = true;
			fetch( NOP.syndicationRetryUrl, {
				method:  'POST',
				headers: { 'Content-Type': 'application/json', 'X-WP-Nonce': nonce },
				body:    JSON.stringify( { post_id: +btn.dataset.post, target: btn.dataset.target } ),
			} ).then( function ( r ) {
				if ( ! r.ok ) { throw new Error( 'retry rejected' ); }
				showToast( __( 'Retrying…' ) );
				return refreshSent();
			} ).catch( function () {
				btn.disabled = false;
				showToast( __( "Couldn't retry that one." ), 'error' );
			} );
		} );
	}

	// Build a form snapshot from a server draft's Micropub source (?q=source). The
	// source doesn't echo post-kind, so the drawer row's known kind is the fallback.
	async function sourceToPost( url, kindHint ) {
		try {
			var res = await fetch( NOP.micropubUrl + '?q=source&url=' + encodeURIComponent( url ), { headers: { 'X-WP-Nonce': nonce } } );
			if ( ! res.ok ) { return null; }
			var p   = ( ( await res.json() ) || {} ).properties || {};
			var get = function ( k ) { return ( k && p[ k ] && p[ k ][0] ) || ''; };
			var type = get( 'post-kind' ) || ( TYPE_CONFIG[ kindHint ] ? kindHint : 'note' );
			if ( ! TYPE_CONFIG[ type ] ) { type = 'note'; }
			// mf2 content can be a plain string or an { html, value } object.
			var content = get( 'content' );
			if ( content && typeof content === 'object' ) { content = content.value || content.html || ''; }
			return {
				id: '', type: type,
				content: String( content || '' ),
				url: get( TYPE_CONFIG[ type ].urlProp ),
				cite: get( 'quote-cite' ), quoteLink: get( 'quotation-of' ), quoteComment: get( 'quote-comment' ),
				isPrivate: get( 'visibility' ) === 'private',
				rsvp: get( 'rsvp' ) || 'yes',
				event: { name: get( 'event-name' ), start: get( 'event-start' ), location: get( 'event-location' ), image: get( 'event-photo' ) },
				tags: Array.isArray( p.category ) ? p.category.slice() : [],
				scheduledAt: null, location: null, syndicateTo: [], files: [],
			};
		} catch ( e ) { return null; }
	}

	// Reopen a draft: local → full restore (blobs); server-only → fetch its source.
	async function reopenDraft( id, serverUrl, kindHint ) {
		var post = id ? await dGet( id ) : null;
		if ( ! post && serverUrl ) {
			post = await sourceToPost( serverUrl, kindHint );
			if ( post ) {
				post.id = 'p' + Date.now() + '-' + Math.random().toString( 36 ).slice( 2, 7 );
				post.serverUrl = serverUrl;
				try { await dPut( post ); } catch ( e ) {}
			}
		}
		if ( ! post ) { showToast( __( "Couldn't open that draft." ), 'error' ); return; }
		clearFields();
		restoreSnapshot( post );
		activeDraftId = post.id;
		showView( 'compose' );
		refreshDraftsCount();
	}

	if ( saveDraftBtn ) { saveDraftBtn.addEventListener( 'click', saveCurrentDraft ); }
	if ( draftsBtn )    { draftsBtn.addEventListener( 'click', openDrafts ); }
	if ( draftsClose )  { draftsClose.addEventListener( 'click', closeDrafts ); }
	if ( sentBtn )      { sentBtn.addEventListener( 'click', openSent ); }
	if ( sentClose )    { sentClose.addEventListener( 'click', closeSent ); }
	var deliveryHandoff = document.getElementById( 'deliveryHandoff' );
	if ( deliveryHandoff ) { deliveryHandoff.addEventListener( 'click', openSent ); }
	if ( draftsList ) {
		draftsList.addEventListener( 'click', function ( e ) {
			var row = e.target.closest( '.draft-row' ); if ( ! row ) { return; }
			var id = row.getAttribute( 'data-id' ), url = row.getAttribute( 'data-url' ), kind = row.getAttribute( 'data-kind' );
			if ( e.target.closest( '.draft-row__delete' ) ) {
				// Hide now, delete once the Undo toast goes away — there's no server-side
				// undelete, so the only safe undo is not having deleted yet.
				row.hidden = true;
				showToast( __( 'Draft deleted' ), null, {
					label: __( 'Undo' ),
					onTap: function () {
						row.hidden = false;
						row.querySelector( '.draft-row__open' ).focus();
					},
					onDismiss: function () {
						if ( id )  { dDelete( id ); }
						if ( url && navigator.onLine ) { mpFetch( { action: 'delete', url: url } ).catch( function () {} ); }
						if ( id && id === activeDraftId ) { activeDraftId = null; }
						row.remove(); refreshDraftsCount();
					},
				} );
				document.querySelector( '#toast .toast__action' ).focus();
				return;
			}
			reopenDraft( id, url, kind );
		} );
	}

	// ── Character counter ──────────────────────────────────────────────────────

	function currentLimit() {
		var lim = 0;
		document.querySelectorAll( '#syndicators input[type="checkbox"]:checked' ).forEach( function ( cb ) {
			var l = CHAR_LIMITS[ cb.value ];
			if ( l ) lim = lim ? Math.min( lim, l ) : l;
		} );
		return lim;
	}

	// A live character count under the textarea — shown the moment you start typing,
	// hidden when the field is empty (or the kind has no content). When syndicators
	// are ticked it reads "len / lowest-limit" and subtly warns (.is-over) once you
	// pass the smallest connected network's limit; with no limit applying it just
	// counts. Looked up per-call: the first updateCounter() runs inside
	// renderSyndicators() at module init, before any cached ref would resolve.
	function updateCounter() {
		var el  = document.getElementById( 'charCount' );
		var hasContent = TYPE_CONFIG[ currentType ].hasContent;
		var len = hasContent ? contentInput.value.length : 0;

		if ( ! hasContent || ! len ) { el.hidden = true; return; }
		var lim = currentLimit();   // smallest char limit among the ticked syndicators
		el.hidden = false;
		el.textContent = lim ? ( len + ' / ' + lim ) : ( len === 1 ? sprintf( __( '%s character' ), len ) : sprintf( __( '%s characters' ), len ) );
		el.classList.toggle( 'is-over', !! lim && len > lim );
	}

	// ── Streak ─────────────────────────────────────────────────────────────────

	function bumpStreak() {
		var key = 'nop_post_count_' + new Date().toISOString().slice( 0, 10 );
		try {
			var n = parseInt( localStorage.getItem( key ) || '0', 10 ) + 1;
			localStorage.setItem( key, String( n ) );
			return n;
		} catch ( e ) { return 0; }
	}


	// ── Toast ──────────────────────────────────────────────────────────────────

	var toastTimer;
	// An action toast can defer work until it's dismissed (e.g. a draft delete that
	// Undo can still call off) — it runs when the toast closes any way but Undo.
	var toastOnDismiss = null;
	function hideToast() {
		var el = document.getElementById( 'toast' );
		el.classList.remove( 'is-visible' );
		clearTimeout( toastTimer );
		var pending = toastOnDismiss;
		toastOnDismiss = null;
		if ( pending ) { pending(); }
	}
	// An optional `action` ({ label, onTap }) makes the toast tappable — Undo a
	// clear, or post past a missing-alt warning. Setting textContent first wipes
	// any button left over from a previous toast. A plain notice auto-dismisses; an
	// actionable one stays until it's used or dismissed — a timed-out action can't
	// be reached by anyone slower than the timer (keyboard, switch, screen reader).
	// Errors are announced assertively (role=alert), notices politely.
	function showToast( message, kind, action ) {
		var el = document.getElementById( 'toast' );
		if ( toastOnDismiss ) { var pending = toastOnDismiss; toastOnDismiss = null; pending(); }
		el.setAttribute( 'role', kind === 'error' ? 'alert' : 'status' );
		el.setAttribute( 'aria-live', kind === 'error' ? 'assertive' : 'polite' );
		el.textContent = message;
		if ( action && action.label ) {
			var btn = document.createElement( 'button' );
			btn.type        = 'button';
			btn.className    = 'toast__action';
			btn.textContent = action.label;
			btn.addEventListener( 'click', function () { toastOnDismiss = null; hideToast(); action.onTap(); } );
			el.appendChild( btn );
			var close = document.createElement( 'button' );
			close.type      = 'button';
			close.className = 'toast__close';
			close.setAttribute( 'aria-label', __( 'Dismiss' ) );
			close.innerHTML = '<svg width="12" height="12" aria-hidden="true" focusable="false"><use href="#nop-x"/></svg>';
			close.addEventListener( 'click', hideToast );
			el.appendChild( close );
			toastOnDismiss = action.onDismiss || null;
		}
		// display + @starting-style (CSS) drive the show/hide transition now — no
		// forced reflow, no hidden-attribute toggling; just flip the class.
		el.className   = 'toast is-visible' + ( kind === 'error' ? ' toast--error' : '' );
		clearTimeout( toastTimer );
		if ( ! action ) {
			toastTimer = setTimeout( function () { el.classList.remove( 'is-visible' ); }, 3500 );
		}
	}
	document.addEventListener( 'keydown', function ( e ) {
		if ( e.key === 'Escape' && document.getElementById( 'toast' ).classList.contains( 'is-visible' ) ) { hideToast(); }
	} );

	// ── Kind order ───────────────────────────────────────────────────────────────
	// The tile order is FIXED (the source order in the markup) so it stays put for
	// muscle memory — the strip never reshuffles under your thumb. MRU is still
	// tracked, but only to pick which kind the app LANDS on at launch (a stable
	// default), not to reorder the dial.
	var KIND_MRU_KEY = 'nop_kind_mru';
	function readKindMru() {
		try { var a = JSON.parse( localStorage.getItem( KIND_MRU_KEY ) || '[]' ); return Array.isArray( a ) ? a : []; }
		catch ( e ) { return []; }
	}
	function recordKindUse( kind ) {
		try {
			var mru = readKindMru().filter( function ( k ) { return k !== kind; } );
			mru.unshift( kind );
			localStorage.setItem( KIND_MRU_KEY, JSON.stringify( mru ) );
		} catch ( e ) {}
	}
	function mruDefaultKind() {
		var mru = readKindMru();
		return ( mru[0] && TYPE_CONFIG[ mru[0] ] ) ? mru[0] : 'note';
	}

	// ── Init ───────────────────────────────────────────────────────────────────

	setInk( app.dataset.type );               // seed :root ink for the initial kind
	app.classList.add( 'no-anim' );           // suppress the re-ink flash for the initial kind
	setPrompt( notePlaceholder() );
	// Defensive: explicit value="" on init. Each browser renders its own empty
	// state for <input type="date"> / <input type="time"> (Chrome shows the
	// dd/mm/yyyy pattern, Safari shows today's date as a hint) — we don't try
	// to override that. input.value is "" when the user hasn't picked, which is
	// all every consumer downstream reads.
	// An empty native date/time field prints its "mm/dd/yyyy" / "--:--" pattern as
	// VALUE text, in full ink, beside text fields whose empty state is a faded
	// placeholder. Mark empty ones so CSS can print the pattern like a placeholder.
	// The value setter is wrapped too: drafts, Clear and the event fetch all set
	// .value directly, which fires no input event.
	var valueProp = Object.getOwnPropertyDescriptor( HTMLInputElement.prototype, 'value' );
	document.querySelectorAll( '.text-field--date, .text-field--time' ).forEach( function ( el ) {
		function sync() { el.classList.toggle( 'is-empty', ! valueProp.get.call( el ) ); }
		Object.defineProperty( el, 'value', {
			configurable: true,
			get: function () { return valueProp.get.call( el ); },
			set: function ( v ) { valueProp.set.call( el, v ); sync(); },
		} );
		el.addEventListener( 'input', sync );
		el.addEventListener( 'change', sync );
		sync();
	} );

	// ── Match screen ─────────────────────────────────────────────────────────
	// The Match kind's screen, under the kind strip. On match day, Start match makes
	// the match post; every take posted here after that is a note tied to it (id and
	// the minute it was written, so the offline queue keeps it), with #UTB for the
	// social copies. Live: score, minute, the latest events and your takes. Off match
	// day: the next game, counting down. Asked again every minute while it shows.
	var matchCard   = document.getElementById( 'matchCard' );
	var matchState  = null;
	var matchHtml   = '';     // the card as last drawn
	var matchMinute = '';     // a minute the author typed or tapped (HT, FT); '' = the live one

	function matchTie() {
		if ( currentType !== 'match' || ! matchState || matchState.state !== 'live' ) { return null; }
		var minute = matchMinute || ( matchState.finished ? '' : matchState.minute );
		return { id: matchState.match, minute: minute };
	}
	function minuteMark( m ) { return /^\d/.test( m ) ? m + '′' : m; }
	function untilKickoff( ts ) {
		var ko = new Date( ts * 1000 ), now = new Date();
		var days = Math.round( ( new Date( ko.getFullYear(), ko.getMonth(), ko.getDate() ) - new Date( now.getFullYear(), now.getMonth(), now.getDate() ) ) / 864e5 );
		if ( days > 1 ) { return sprintf( __( '%s days to go' ), days ); }
		if ( days === 1 ) { return __( 'Tomorrow' ); }
		var mins = Math.round( ( ts * 1000 - now ) / 6e4 );
		if ( mins <= 0 ) { return __( 'Under way' ); }
		if ( mins < 60 ) { return sprintf( __( 'Kick-off in %s min' ), mins ); }
		return sprintf( __( 'Kick-off in %s' ), Math.floor( mins / 60 ) + 'h ' + String( mins % 60 ).padStart( 2, '0' ) + 'm' );
	}
	// "Sat 19 Dec · KO 15:00", as the match page's dateline.
	function koTime( ts ) {
		var d = new Date( ts * 1000 ), lang = document.documentElement.lang || undefined;
		return d.toLocaleDateString( lang, { weekday: 'short', day: 'numeric', month: 'short' } ).replace( /,/g, '' )
			+ ' · ' + sprintf( __( 'KO %s' ), d.toLocaleTimeString( lang, { hour: '2-digit', minute: '2-digit', hour12: false } ) );
	}
	var EVENT_LABEL = { goal: __( 'Goal' ), 'own-goal': __( 'Own goal' ), penalty: __( 'Penalty' ), 'missed-penalty': __( 'Penalty missed' ), yellow: __( 'Yellow card' ), 'second-yellow': __( 'Second yellow' ), red: __( 'Red card' ), sub: __( 'Sub' ), 'var': __( 'VAR' ) };

	function renderMatch() {
		if ( ! matchCard ) { return; }
		var m = matchState;
		if ( currentType !== 'match' || ! m ) { matchCard.hidden = true; matchHtml = ''; return; }
		if ( document.activeElement && document.activeElement.id === 'matchMinute' ) { return; }   // don't redraw under the author's thumb
		var meta = [ m.competition, m.venue ].filter( Boolean ).map( escHtml ).join( ' · ' );
		var html;
		if ( m.state === 'none' ) {
			html = '<p class="match-card__kicker">' + escHtml( __( 'No game scheduled' ) ) + '</p>';
		} else if ( m.state === 'next' ) {
			// A teletext ticker: the fixture crawls past behind a fixed label (two copies for a seamless loop).
			var line = [ m.home + ' v ' + m.away, m.competition, m.venue, koTime( m.kickoff ), untilKickoff( m.kickoff ) ].filter( Boolean )
				.map( function ( t ) { return '<span class="tt-item">' + escHtml( t ) + '</span>'; } ).join( '<span class="tt-sep" aria-hidden="true">·</span>' );
			html = '<p class="tt-label">' + escHtml( __( 'Next match' ) ) + '</p>'
				+ '<div class="tt-ticker"><p class="tt-ticker__track"><span>' + line + '</span><span aria-hidden="true">' + line + '</span></p></div>';
		} else if ( m.state === 'today' ) {
			html = '<p class="match-card__kicker"><span class="match-card__live">' + escHtml( __( 'Match day' ) ) + '</span> ' + escHtml( untilKickoff( m.kickoff ) ) + '</p>'
				+ '<p class="match-card__teams">' + escHtml( m.home ) + ' <span class="match-card__v">v</span> ' + escHtml( m.away ) + '</p>'
				+ '<p class="match-card__meta">' + meta + ' · ' + escHtml( koTime( m.kickoff ) ) + '</p>'
				+ '<button type="button" class="match-card__start" id="matchStart">' + escHtml( __( 'Start match' ) ) + '</button>';
		} else {
			var pre   = ! m.minute && ! m.finished && m.kickoff * 1000 > Date.now();
			var clock = m.finished ? __( 'Full time' ) : ( pre ? untilKickoff( m.kickoff ) : minuteMark( m.minute ) );
			var score = m.score ? '<b class="match-card__score">' + escHtml( m.score ) + '</b>' : '<span class="match-card__v">v</span>';
			html = '<p class="match-card__kicker"><span class="match-card__live">' + escHtml( clock ) + '</span> ' + meta + '</p>'
				+ '<p class="match-card__teams">' + escHtml( m.home ) + ' ' + score + ' ' + escHtml( m.away ) + '</p>';
			if ( m.events && m.events.length ) {
				html += '<ol class="match-card__events">' + m.events.slice().reverse().slice( 0, 3 ).map( function ( e ) {
					return '<li><span>' + escHtml( minuteMark( e.minute ) ) + '</span> ' + escHtml( EVENT_LABEL[ e.type ] || e.detail ) + ' · ' + escHtml( e.player ) + ' (' + escHtml( e.side === 'home' ? m.home : m.away ) + ')</li>';
				} ).join( '' ) + '</ol>';
			}
			html += '<div class="match-card__tie">' + escHtml( __( 'Your take joins the match at' ) )
				+ ' <input class="match-card__minute" id="matchMinute" inputmode="text" maxlength="5" aria-label="' + escHtml( __( 'Minute' ) ) + '" placeholder="' + escHtml( m.finished ? 'FT' : ( m.minute || '–' ) ) + '" value="' + escHtml( matchMinute ) + '">'
				+ '<button type="button" class="match-card__quick" data-minute="HT">HT</button>'
				+ '<button type="button" class="match-card__quick" data-minute="FT">FT</button></div>';
			if ( m.takes && m.takes.length ) {
				html += '<details class="match-card__takes"><summary>' + escHtml( sprintf( __( 'Your takes (%s)' ), m.takes.length ) ) + '</summary><ol>'
					+ m.takes.map( function ( t ) {
						return '<li><span>' + escHtml( minuteMark( t.minute ) ) + '</span> <a href="' + escHtml( t.url ) + '">' + escHtml( t.text ) + '</a>'
							+ ( t.edit ? ' <a class="match-card__edit" href="' + escHtml( t.edit ) + '">' + escHtml( __( 'Edit' ) ) + '</a>' : '' ) + '</li>';
					} ).join( '' ) + '</ol></details>';
			}
		}
		// Same card as last time (the minute's poll found nothing new): leave it, so a
		// ticker keeps its place and an open list stays as it is.
		if ( html === matchHtml && ! matchCard.hidden ) { return; }
		matchHtml = html;
		var wasOpen = !! matchCard.querySelector( '.match-card__takes[open]' );
		matchCard.innerHTML = html;
		matchCard.classList.toggle( 'is-live', m.state === 'live' );
		matchCard.classList.toggle( 'is-ticker', m.state === 'next' );
		// Crawl at the masthead ticker's speed: one copy's width at TK_SPEED px/s.
		var ttTrack = matchCard.querySelector( '.tt-ticker__track' );
		if ( ttTrack ) { matchCard.hidden = false; makeCrawl( ttTrack, '--tt-dur' ).start( ttTrack.firstChild.getBoundingClientRect().width ); }
		if ( wasOpen ) { var d = matchCard.querySelector( '.match-card__takes' ); if ( d ) { d.open = true; } }
		matchCard.hidden = false;
		updatePostBtn();
	}

	function loadMatch() {
		if ( ! NOP.matchUrl || ! navigator.onLine ) { return; }
		fetch( NOP.matchUrl, { headers: { 'X-WP-Nonce': nonce }, credentials: 'same-origin' } )
			.then( function ( r ) { return r.ok ? r.json() : null; } )
			.then( function ( data ) { if ( data && data.state ) { matchState = data; renderMatch(); } } )
			.catch( function () {} );   // keep the last card; the next minute tries again
	}

	function startMatch( btn ) {
		btn.disabled = true;
		btn.textContent = __( 'Starting…' );
		fetch( NOP.matchStartUrl, { method: 'POST', headers: { 'X-WP-Nonce': nonce }, credentials: 'same-origin' } )
			.then( function ( r ) { return r.json().then( function ( data ) { if ( ! r.ok ) { throw new Error( data && data.message ? data.message : r.status ); } return data; } ); } )
			.then( function ( data ) { matchState = data; renderMatch(); contentInput.focus(); } )
			.catch( function ( err ) {
				btn.disabled = false;
				btn.textContent = __( 'Start match' );
				showToast( sprintf( __( 'Something went wrong: %s' ), err.message ), 'error' );
			} );
	}

	if ( matchCard ) {
		matchCard.addEventListener( 'input', function ( e ) {
			if ( e.target.id === 'matchMinute' ) { matchMinute = e.target.value.replace( /[′']/g, '' ).trim().toUpperCase(); }
		} );
		matchCard.addEventListener( 'click', function ( e ) {
			if ( e.target.id === 'matchStart' ) { startMatch( e.target ); return; }
			var q = e.target.closest( '.match-card__quick' );
			if ( ! q ) { return; }
			matchMinute = q.dataset.minute;
			var input = document.getElementById( 'matchMinute' );
			if ( input ) { input.value = matchMinute; }
			contentInput.focus();
		} );
		// Only while the Match screen shows: no point asking about a match nobody is looking at.
		setInterval( function () { if ( ! document.hidden && currentType === 'match' ) { loadMatch(); } }, 60000 );
		document.addEventListener( 'visibilitychange', function () { if ( ! document.hidden && currentType === 'match' ) { loadMatch(); } } );
		if ( currentType === 'match' ) { loadMatch(); }
	}

	if ( eventStartDate ) { eventStartDate.value = ''; }
	if ( eventStartTime ) { eventStartTime.value = ''; }
	var hadDraft = false;
	try { hadDraft = !! localStorage.getItem( DRAFT_KEY ); } catch ( e ) {}
	loadDraft();
	if ( ! hadDraft ) { switchType( mruDefaultKind() ); }   // no draft → open on the last-used kind
	applyShareParams();                                     // a share/Shortcut overrides the above
	refreshDraftsCount();                                   // surface the saved-drafts badge
	refreshSentCount();                                     // and anything still in flight
	updateCounter();
	autoGrowContent();
	app.offsetHeight;                         // flush, then re-enable transitions
	app.classList.remove( 'no-anim' );
	alignHalftone();
	requestAnimationFrame( alignHalftone );   // re-align once layout (safe-area) settles
	if ( document.fonts && document.fonts.ready ) { document.fonts.ready.then( alignHalftone ); }  // and after the web font reflows the masthead
	updateTypeFades();
	requestAnimationFrame( updateTypeFades );  // after layout settles

} )();
