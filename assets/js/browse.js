/**
 * Browse — the `nop-indieweb/browse` Interactivity store.
 *
 * Makes a wall of entries (the Logbook, a kind's archive, any wall a theme
 * adds with the `nop_indieweb_is_wall` filter) feel like an app without
 * changing what the server renders; every link still works as a page load.
 * Any block theme gets it: the plugin marks the template's <main> (Browse,
 * includes/browse/class-browse.php) and the contract is a few classes.
 *
 * - Filters and pages swap in place: links in a Query Pagination, a Terms
 *   Query or anything inside `.nop-wall-filter` navigate with the core
 *   router, which replaces the wall (and `.nop-wall-crumbs`) and keeps the
 *   header, scroll and focus. A new page lands under `--nop-wall-offset`;
 *   a filter leaves the scroll alone.
 * - Links are fetched on hover, so the click usually finds the page waiting.
 * - An entry (a kind post's title or date link) opens over the wall.
 *   Its page (`?entry`, the Entry template) attaches to <body>; the page
 *   handed to the router also carries the current wall and styles, so
 *   nothing behind it changes. The address is the entry's, Back or Escape
 *   closes it, and focus returns to the link it came from.
 * - The controls (`.nop-entry-nav`, with `.nop-entry__previous`, `__next`,
 *   `__close`) and the left/right keys step through the wall in place,
 *   replacing the address, so Close still returns to the wall.
 * - A Details in the entry marked `data-nop-sheet` is a sheet over it (a
 *   story's conversation): Escape closes it before the entry, and the
 *   entry's video pauses while it is open.
 * - Opening morphs the post into the entry (a view transition named
 *   nop-entry), and closing morphs it back. The scrim has no animation of
 *   its own: it is in the open picture and gone from the closing one, so the
 *   transition's root cross-fade fades it, composited, with the morph.
 * - Speed: an entry is made ready before it is opened (fetched, built for
 *   the router, prefetched, its first picture decoded, in idle time) when
 *   the pointer rests on it and for an open entry's neighbours.
 */
import { store, getElement, withSyncEvent } from '@wordpress/interactivity';

const REGION = 'data-wp-router-region';
// Named as the initiator of the wall's own navigations, so state.wallBusy can tell them from opening an entry.
const WALL = 'nop-indieweb/wall';
const entries = new Map();
// Entries made ready for the router, by address: the wall they were built against, and the promise.
const ready = new Map();
let wallVersion = 0;
let opener = null;
// Whether core's Image lightbox was open when the key went down: it closes itself on Escape before our handler
// runs, so without this one press would close the lightbox and the entry under it. Read in the capture phase.
let lightboxOpenAtKey = false;
document.addEventListener(
	'keydown',
	() => {
		lightboxOpenAtKey = !! document.querySelector( '.wp-lightbox-overlay.active' );
	},
	true
);

// Block style variations (a theme's Flush heading, say) are styled through classes WordPress numbers in render order
// (is-style-flush--31), with their rules in one stylesheet per page. The router swaps that sheet for the next page's,
// where the numbers belong to other blocks, but never swaps the header or footer: their classes would come to mean
// nothing, or another block's style (the footer's Flush heading lost its capitals and weight, and its Fit text size, set
// for them, ran past the window and scrolled the page sideways). So the rules for blocks outside the router's regions are
// kept as the page loaded them, in a sheet the router never touches, under class names no page hands out.
const keepVariations = () => {
	const sheet = document.getElementById( 'block-style-variation-styles-inline-css' )?.sheet;
	if ( ! sheet || ! document.adoptedStyleSheets ) {
		return;
	}
	const kept = new Map();
	document.querySelectorAll( '[class*="is-style-"]' ).forEach( ( element ) => {
		if ( element.closest( `[${ REGION }]` ) ) {
			return;
		}
		[ ...element.classList ].forEach( ( name ) => {
			if ( /^is-style-\S+--\d+$/.test( name ) ) {
				kept.set( name, name + '-kept' );
				element.classList.replace( name, name + '-kept' );
			}
		} );
	} );
	if ( ! kept.size ) {
		return;
	}
	const names = new RegExp( `\\.(${ [ ...kept.keys() ].join( '|' ) })(?![\\w-])`, 'g' );
	const rules = [ ...sheet.cssRules ]
		.map( ( rule ) => rule.cssText )
		.filter( ( text ) => text.match( names ) )
		.map( ( text ) => text.replace( names, ( match, name ) => '.' + kept.get( name ) ) );
	const keep = new window.CSSStyleSheet();
	keep.replaceSync( rules.join( '\n' ) );
	document.adoptedStyleSheets = [ ...document.adoptedStyleSheets, keep ];
};
keepVariations();

const idle = ( callback ) =>
	window.requestIdleCallback
		? window.requestIdleCallback( callback, { timeout: 400 } )
		: window.setTimeout( callback, 1 );

const wait = ( ms ) => new Promise( ( resolve ) => window.setTimeout( resolve, ms ) );

const router = () => import( '@wordpress/interactivity-router' );

// The open entry's kind on <html> (data-nop-entry-kind), so a theme can colour the wall around it without
// html:has(), which Safari is slow to re-check when the router swaps the entry in place.
const markKind = () => {
	const panel = document.querySelector( 'body > .nop-entry' );
	// Lay the swapped-in entry out from scratch: Safari kept sizes from the previous entry. One synchronous
	// detach and read, before any paint, so nothing flickers.
	if ( panel ) {
		panel.style.display = 'none';
		void panel.offsetHeight;
		panel.style.display = '';
	}
	const kind = panel?.className.match( /\bnop-kind-([\w-]+)/ )?.[ 1 ];
	if ( kind ) {
		document.documentElement.dataset.nopEntryKind = kind;
	} else {
		delete document.documentElement.dataset.nopEntryKind;
	}
};

const reducedMotion = () =>
	window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;

const isPlainClick = ( event, link ) =>
	link &&
	0 === event.button &&
	! event.metaKey &&
	! event.ctrlKey &&
	! event.shiftKey &&
	! event.altKey &&
	( ! link.target || '_self' === link.target ) &&
	! link.hasAttribute( 'download' ) &&
	link.origin === window.location.origin;

const withTransition = ( update ) =>
	document.startViewTransition && ! reducedMotion()
		? document.startViewTransition( update ).finished
		: update();

// Both caches hold whole entry pages (about 150KB of HTML and styles each, and the router keeps its own copy of what it is
// handed), so a long visit would grow without end: the most recently used few are kept, the rest fetched again if wanted.
const KEEP = 24;
const remember = ( map, key, value ) => {
	map.delete( key );
	map.set( key, value );
	for ( const oldest of map.keys() ) {
		if ( map.size <= KEEP ) {
			break;
		}
		map.delete( oldest );
	}
};

const fetchEntry = ( href ) => {
	const known = entries.get( href );
	if ( known ) {
		remember( entries, href, known );
		return known;
	}
	// ?entry renders the Entry template (the spread) instead of the full page.
	const request = fetch( href + ( href.includes( '?' ) ? '&' : '?' ) + 'entry' ).then( ( response ) =>
		response.ok ? response.text() : Promise.reject()
	);
	remember( entries, href, request );
	return request;
};

/**
 * The rules in one stylesheet's text that another's lacks, as text (parsed by
 * the browser, compared rule by rule).
 *
 * @param {string} have The sheet already on this page.
 * @param {string} next The entry page's copy.
 * @return {string} The missing rules, or an empty string.
 */
const newRules = ( have, next ) => {
	const parse = ( text ) => {
		const sheet = new window.CSSStyleSheet();
		sheet.replaceSync( text );
		return [ ...sheet.cssRules ].map( ( rule ) => rule.cssText );
	};
	try {
		const known = new Set( parse( have ) );
		return parse( next ).filter( ( rule ) => ! known.has( rule ) ).join( '\n' );
	} catch {
		return next;
	}
};

/**
 * The entry page with this page's regions and styles folded in, so the router
 * updates nothing but the attached entry. The router turns off any stylesheet
 * missing from the page it is given, so this page's sheets come along; the
 * entry's own copies of them, and its classic scripts (which the router never
 * runs), are dropped so there is less to parse and compare.
 *
 * @param {string} html The entry page's HTML.
 * @return {{html: string, picture: Promise}|null} The page to hand the router and its picture decoding, or null if it has no entry.
 */
const entryPage = ( html ) => {
	const page = new window.DOMParser().parseFromString( html, 'text/html' );
	if ( ! page.querySelector( `[${ REGION }*="nop-indieweb/entry"]` ) ) {
		return null;
	}
	const sheetKey = ( sheet ) =>
		sheet.tagName + ( sheet.id || '' ) + ( sheet.href || sheet.textContent );
	const present = new Set(
		[ ...document.querySelectorAll( 'style, link[rel=stylesheet]' ) ].map( sheetKey )
	);
	page.querySelectorAll( 'style, link[rel=stylesheet]' ).forEach( ( sheet ) => {
		if ( present.has( sheetKey( sheet ) ) ) {
			sheet.remove();
		}
	} );
	page.querySelectorAll( 'script' ).forEach( ( script ) => {
		const type = script.type;
		if ( 'module' !== type && 'importmap' !== type && 'application/json' !== type ) {
			script.remove();
		}
	} );
	// The router keeps this page's copy of any stylesheet the entry page shares
	// by name, so styles generated for the entry's own blocks (block-support
	// layout, block style variations) would be lost. Those travel inside the
	// entry region instead.
	// Only the rules this page lacks travel: a whole sheet appended after this
	// page's styles would also repeat every shared rule later in the cascade and
	// undo this page's own overrides (the global styles differ only by the
	// per-block rules WordPress prints for the blocks on each page).
	const region = page.querySelector( `main[${ REGION }*="nop-indieweb/entry"]` );
	page.querySelectorAll( 'style[id]' ).forEach( ( sheet ) => {
		const ours = document.getElementById( sheet.id );
		if ( ! region || ! ours || ours.textContent === sheet.textContent ) {
			return;
		}
		const extra = newRules( ours.textContent, sheet.textContent );
		sheet.remove();
		if ( extra ) {
			const style = page.createElement( 'style' );
			style.className = 'nop-entry-styles';
			style.textContent = extra;
			region.append( style );
		}
	} );
	// Duotone (a block's Duotone setting) points at an SVG filter WordPress prints at the foot of the page, outside
	// the entry region; it travels inside the region too, unless this page has its own copy outside any entry (a copy
	// inside the open entry goes when the next entry replaces it).
	page.querySelectorAll( 'svg filter[id^="wp-duotone-"]' ).forEach( ( filter ) => {
		const ours = document.getElementById( filter.id );
		if ( region && ( ! ours || ours.closest( `[${ REGION }*="nop-indieweb/entry"]` ) ) ) {
			region.append( filter.closest( 'svg' ) );
		}
	} );
	// Decode the entry's first picture now, so it is on screen the moment the entry opens.
	const img = region?.querySelector( 'img' );
	let picture = Promise.resolve();
	if ( img?.getAttribute( 'src' ) ) {
		const preload = new window.Image();
		if ( img.sizes ) {
			preload.sizes = img.sizes;
		}
		if ( img.srcset ) {
			preload.srcset = img.srcset;
		}
		preload.src = img.getAttribute( 'src' );
		picture = preload.decode().catch( () => {} );
	}
	document.querySelectorAll( `[${ REGION }]` ).forEach( ( region ) => {
		const id = region.getAttribute( REGION );
		if ( id.includes( 'nop-indieweb/entry' ) ) {
			return;
		}
		const copy = page.importNode( region, true );
		const twin = page.querySelector(
			`[${ REGION }="${ window.CSS.escape( id ) }"]`
		);
		if ( twin ) {
			twin.replaceWith( copy );
		} else {
			page.body.append( copy );
		}
	} );
	document
		.querySelectorAll( 'style, link[rel=stylesheet]' )
		.forEach( ( sheet ) => {
			page.head.append( page.importNode( sheet, true ) );
		} );
	return { html: page.documentElement.outerHTML, picture };
};

/**
 * Make an entry ready to open: fetched, built for the router against the wall
 * as it is now, prefetched into the router, its picture decoded. Once per
 * entry per wall; a filter or page change makes the wall new.
 *
 * @param {string} href Entry address.
 * @return {Promise<boolean>} Resolves true when the entry can open at once.
 */
const prepareEntry = ( href ) => {
	const known = ready.get( href );
	if ( known && known.version === wallVersion ) {
		return known.promise;
	}
	const promise = ( async () => {
		const prepared = entryPage( await fetchEntry( href ) );
		if ( ! prepared ) {
			return false;
		}
		const { actions: routerActions } = await router();
		await routerActions.prefetch( href, { html: prepared.html, force: true } );
		// Wait for the picture, but never long: the entry can open while it finishes.
		await Promise.race( [ prepared.picture, wait( 300 ) ] );
		return true;
	} )();
	promise.catch( () => ready.delete( href ) );
	remember( ready, href, { version: wallVersion, promise } );
	return promise;
};

const panel = () => document.querySelector( 'body > .nop-entry' );

// The panel takes the transition's name only while it morphs (see overlay.css).
const namePanel = ( name ) => {
	const element = panel();
	if ( element ) {
		element.style.viewTransitionName = name;
	}
};

// How long a pointer rests on a tile before its entry is fetched (ms), and the tile it is resting on.
const DWELL = 90;
let dwell = 0;
let dwellHref = '';
let dwellPost = null;
const cancelDwell = () => {
	window.clearTimeout( dwell );
	dwell = 0;
	dwellHref = '';
	dwellPost = null;
};

const prepareSoon = ( href ) => idle( () => prepareEntry( href ).catch( () => {} ) );

// A wall's entry links: a kind post's title or date link in a Query Loop (never its other links: kind, like, source).
const ENTRY_LINK = '.wp-block-post[class*="nop_kind-"] :is(.wp-block-post-title, .wp-block-post-date, .wp-block-post-featured-image) a[href]';
const FILTER_LINK = '.wp-block-query-pagination, .wp-block-terms-query, .nop-wall-filter, .nop-wall-chips, .nop-wall-clear, .nop-years';
const isEntryLink = ( link ) => !! link?.closest( '.nop-wall' ) && link.matches( ENTRY_LINK );
// The post an entry link belongs to: what the entry morphs out of and back into.
const postOf = ( link ) => link?.closest( '.wp-block-post' );

/**
 * The wall's entries in order: one link per post (its title, its picture, or its date when
 * the title is hidden).
 *
 * @return {HTMLAnchorElement[]} Links.
 */
const tileLinks = () => {
	const seen = new Set();
	return [
		...document.querySelectorAll(
			'.nop-wall ' + ENTRY_LINK
		),
	].filter( ( link ) => {
		if ( link.origin !== window.location.origin || seen.has( link.href ) ) {
			return false;
		}
		seen.add( link.href );
		return true;
	} );
};

/**
 * The tile before or after the open entry on the wall.
 *
 * @param {number} step -1 or 1.
 * @return {HTMLAnchorElement|null} Link, or null at either end.
 */
function neighbour( step ) {
	const links = tileLinks();
	const index = links.findIndex( ( link ) => link.href === state.entryUrl );
	return index < 0 ? null : links[ index + step ] ?? null;
}

let searchTimer = 0;
// What is in the wall's search field as of the last keystroke, and where the caret was: a swap puts it back.
let typing = { value: '', start: null, end: null, composing: false };

// The bar's pills (Term Name links in its Terms Query lists) not already chosen, each with its name as shown, without its count.
const pills = () =>
	[ ...document.querySelectorAll( '.nop-wall-filters .wp-block-terms-query a[href]:not([aria-current])' ) ].map( ( link ) => ( {
		link,
		name: [ ...link.childNodes ]
			.filter( ( node ) => ! node.classList?.contains( 'nop-wall-count' ) )
			.map( ( node ) => node.textContent )
			.join( '' )
			.trim()
			.toLowerCase(),
	} ) );

// The pills what is typed points at: a name, or any word in it, that begins with it ("exer" finds Exercise, "quar"
// Cathedral Quarter).
const matchingPills = ( text ) => {
	const typed = text.trim().toLowerCase();
	if ( ! typed ) {
		return [];
	}
	return pills().filter( ( { name } ) => name.startsWith( typed ) || name.split( /\s+/ ).some( ( word ) => word.startsWith( typed ) ) );
};

// The pill Enter picks: the one whose name is what was typed, or the only one it points at; otherwise Enter keeps the words.
const pickedPill = ( text ) => {
	const matches = matchingPills( text );
	const typed = text.trim().toLowerCase();
	return ( matches.find( ( { name } ) => name === typed ) ?? ( 1 === matches.length ? matches[ 0 ] : null ) )?.link ?? null;
};

// Typing points at pills: the ones it matches stand out (is-match) and the rest step back (is-dim), so a kind or tag can
// be seen, and picked with Enter, before the text search finds nothing for its name. Marked on each pill, not on the bar,
// as the bar's own class is the store's to set. Again after every swap, which brings fresh pills.
const markPills = () => {
	const text = document.querySelector( '.nop-wall-filters input[type="search"]' )?.value ?? '';
	const matches = new Set( matchingPills( text ).map( ( { link } ) => link ) );
	document.querySelectorAll( '.nop-wall-filters .wp-block-terms-query a[href]' ).forEach( ( link ) => {
		link.classList.toggle( 'is-match', matches.has( link ) );
		link.classList.toggle( 'is-dim', matches.size > 0 && ! matches.has( link ) );
	} );
	// On a phone a list scrolls sideways: bring the first match into its row (block: nearest leaves the page where it is).
	[ ...matches ][ 0 ]?.closest( 'li' )?.scrollIntoView( { block: 'nearest', inline: 'nearest', behavior: 'instant' } );
};

// An open (or step) in flight, and a Close asked for while it was: the entry is shown first, then closed, never half of each.
let opening = false;
let closeQueued = false;

// While a sheet is open over the entry (a Details marked data-nop-sheet) its video waits, and plays on when it closes.
// The toggle event does not bubble, so it is heard on the way down.
let sheetPaused = null;
document.addEventListener(
	'toggle',
	( { target: sheet } ) => {
		const video = sheet.matches?.( 'details[data-nop-sheet]' ) && sheet.closest( '.nop-entry' )?.querySelector( 'video' );
		if ( video && sheet.open && ! video.paused ) {
			sheetPaused = video;
			video.pause();
		} else if ( video && ! sheet.open && sheetPaused === video ) {
			sheetPaused = null;
			video.play().catch( () => {} );
		}
	},
	true
);

// Where the last press began, for closeOnScrim. Heard on the way down, before anything under it can change.
let pressedAt = null;
document.addEventListener( 'pointerdown', ( event ) => {
	pressedAt = event.target;
}, true );

const isTyping = ( event ) =>
	event.target.closest?.( 'input, textarea, select, [contenteditable]' );

const { state, actions } = store( 'nop-indieweb/browse', {
	state: {
		entryUrl: '',
		// The wall's filter bar (a Group with the class nop-wall-filters): its kinds and topics show while it is in use.
		filtersOpen: false,
		get entryRole() {
			return state.entryOpen ? 'dialog' : null;
		},
		// aria-modal only while the entry is a dialog: an aria-* bind writes false as "false", and aria-modal on an
		// entry's own page (a main, not a dialog) is an error, so closed it is no attribute at all.
		get entryModal() {
			return state.entryOpen ? true : null;
		},
		get hasPrevious() {
			return !! neighbour( -1 );
		},
		get hasNext() {
			return !! neighbour( 1 );
		},
		get entryOpen() {
			return (
				!! state.entryUrl &&
				// Compared without the hash, so a jump within the entry never reads as leaving it.
				store( 'core/router' ).state.url.split( '#' )[ 0 ] === state.entryUrl.split( '#' )[ 0 ]
			);
		},
		// The wall is on its way (a filter, a search, a page): core's router says so while it fetches (WordPress 7.2+;
		// before that, never). Opening an entry is not the wall changing, so only the wall's own navigations count.
		get wallBusy() {
			const router = store( 'core/router' ).state;
			return !! router.navigating && WALL === router.initiator;
		},
	},
	actions: {
		follow: withSyncEvent( function* ( event ) {
			const link = event.target.closest( 'a[href]' );
			if (
				! isPlainClick( event, link ) ||
				link.closest( '.wp-block-nop-indieweb-like-button' )
			) {
				return;
			}
			if ( isEntryLink( link ) ) {
				event.preventDefault();
				opener = link;
				yield actions.openEntry( link.href );
				return;
			}
			if ( ! link.closest( FILTER_LINK ) ) {
				return;
			}
			event.preventDefault();
			// A choice made in the filter bar (a pill, a chip, Clear all) keeps the bar in use. Noted before the swap: the
			// bar is replaced with the wall, so afterwards the clicked link is no longer in the page at all.
			const inBar = !! link.closest( '.nop-wall-filters' );
			const keepOpen = inBar && state.filtersOpen;
			const { actions: routerActions } = yield router();
			const region = getElement().ref;
			// A choice in the bar swaps the wall at once (no cross-fade: the bar itself is in the picture, and fading it
			// read as the drawer flickering); pagination keeps its transition.
			if ( inBar ) {
				yield routerActions.navigate( link.href, { initiator: WALL } );
			} else {
				yield withTransition( () => routerActions.navigate( link.href, { initiator: WALL } ) );
			}
			state.filtersOpen = keepOpen;
			// The wall is new: entries made ready against the old one are rebuilt when next wanted.
			wallVersion += 1;
			// A filter changes the wall in place, with no scroll. A new page lands on
			// the wall itself, below a sticky header (--nop-wall-offset), since its
			// links sit at the wall's foot.
			const wall = region.querySelector( '.wp-block-query' ) ?? region;
			const header = parseFloat(
				getComputedStyle( document.documentElement ).getPropertyValue(
					'--nop-wall-offset'
				)
			);
			if (
				link.closest( '.wp-block-query-pagination' ) &&
				wall.getBoundingClientRect().top < ( header || 0 )
			) {
				wall.scrollIntoView( {
					behavior: reducedMotion() ? 'instant' : 'smooth',
				} );
			}
			// A choice in the open bar keeps it in use: focus goes back to its search. A chip removed with the bar closed
			// leaves it closed (focusing the search would open it).
			if ( inBar ) {
				markPills();
				if ( keepOpen ) {
					region.querySelector( '.nop-wall-filters input[type="search"]' )?.focus( { preventScroll: true } );
				}
				return;
			}
			region.focus( { preventScroll: true } );
		} ),
		// The filter bar opens when anything in it takes focus, and stays open while the wall swaps under it (a choice
		// replaces the bar too, and focus is lost with the old one). It closes on Escape, on a click elsewhere, or when
		// focus moves on to something outside it (the keyboard's Tab). A click, not a press: closing on the press
		// lifted the wall under the pointer, so the click landed on whatever moved under it and a tile took two clicks.
		// One click on a tile opens it, and the drawer closes behind.
		openFilters() {
			state.filtersOpen = true;
		},
		leaveFilters( event ) {
			const next = event.relatedTarget;
			// Focus taken by a press (the pointer is on what took it) is left to the click that follows.
			if ( next && ! next.matches( ':hover' ) && ! next.closest( '.nop-wall-filters' ) ) {
				state.filtersOpen = false;
			}
		},
		// A target no longer in the page was swapped out with the wall: Safari runs this after a chip's swap, and the
		// closed drawer then could not reopen, focus still being in the search.
		outsideFilters( event ) {
			if ( state.filtersOpen && event.target.isConnected && ! event.target.closest?.( '.nop-wall-filters' ) ) {
				state.filtersOpen = false;
			}
		},
		// Pressing a pill or a chip must not take focus out of the search: Safari does not focus a link on click, so
		// the search would blur, the bar would read as no longer in use and the drawer would close before the click
		// landed. Holding the press keeps focus (and the drawer) where it is; the click still follows the link.
		holdFilters: withSyncEvent( ( event ) => {
			if ( event.target.closest?.( '.nop-wall-filters a' ) ) {
				event.preventDefault();
			}
		} ),
		filterKeys: withSyncEvent( ( event ) => {
			// Backspace in the empty search removes the last chip, as in any token field.
			if ( 'Backspace' === event.key && event.target.matches?.( 'input[type="search"]' ) && ! event.target.value ) {
				const chips = event.target.closest( '.nop-wall-filters' )?.querySelectorAll( '.nop-wall-chip' );
				if ( chips?.length ) {
					event.preventDefault();
					chips[ chips.length - 1 ].click();
				}
				return;
			}
			if ( 'Escape' === event.key && state.filtersOpen ) {
				event.stopPropagation();
				state.filtersOpen = false;
				event.target.blur?.();
			}
		} ),
		// The wall's search (a Search block with the class nop-wall-search): as you type (after a pause) or on submit,
		// the wall is swapped for the results, the address keeping the search with the other filters.
		searchWall: withSyncEvent( function* ( event ) {
			const form = event.target.closest( 'form' );
			if ( 'submit' === event.type ) {
				event.preventDefault();
				// A search still waiting to run would land after this one, with the bar as it was.
				window.clearTimeout( searchTimer );
				// Enter on a kind's or tag's name picks that pill, as a click would, instead of searching the text for it. The
				// pill's address carries the typed search (the wall was searched as you typed), which the pill replaces.
				const field = form.querySelector( 'input[type="search"]' );
				const pill = pickedPill( field.value );
				// Either way the field empties: Enter turns what was typed into a chip.
				typing = { value: '', start: 0, end: 0, composing: false };
				if ( pill ) {
					const to = new URL( pill.href );
					to.searchParams.delete( 'q' );
					pill.setAttribute( 'href', to.toString().replace( /%2C/g, ',' ).replace( /%2B/g, '+' ) );
					field.value = '';
					markPills();
					pill.click();
					return;
				}
			} else {
				typing = {
					value: event.target.value,
					start: event.target.selectionStart,
					end: event.target.selectionEnd,
					composing: !! event.isComposing,
				};
				markPills();
				window.clearTimeout( searchTimer );
				yield new Promise( ( resolve ) => {
					searchTimer = window.setTimeout( resolve, 350 );
				} );
			}
			const url = new URL( form.action );
			const data = new FormData( form );
			// Enter keeps what was typed as a chip: it joins the kept words (words) and the field empties for more.
			if ( 'submit' === event.type ) {
				const typed = String( data.get( 'q' ) || '' ).replace( /,/g, ' ' ).trim();
				if ( typed ) {
					const kept = String( data.get( 'words' ) || '' ).split( ',' ).filter( Boolean );
					data.set( 'words', [ ...kept, typed ].join( ',' ) );
					data.delete( 'q' );
					form.querySelector( 'input[name="q"]' ).value = '';
				}
			}
			data.forEach( ( value, key ) => {
				if ( String( value ).trim() ) {
					url.searchParams.set( key, String( value ).trim() );
				}
			} );
			const href = url.toString().replace( /%2C/g, ',' ).replace( /%2B/g, '+' );
			if ( href === window.location.href ) {
				return;
			}
			const { actions: routerActions } = yield router();
			const typed = form.querySelector( 'input[type="search"]' );
			const wasFocused = document.activeElement === typed;
			yield routerActions.navigate( href, { replace: 'submit' !== event.type, initiator: WALL } );
			markPills();
			// The swap renders the field as the server saw it when the request left, so letters typed while the page was on
			// its way would be lost, and the word misspelled under your fingers. It can also replace or move the field (Enter
			// adds a chip before it), which loses focus. The field gets back what is really typed, and the caret where it was,
			// before anything is painted. Not mid-composition (an accented letter, a CJK word), which only the keyboard may change.
			const field = document.querySelector( '.nop-wall-filters input[type="search"]' );
			if ( ! field ) {
				return;
			}
			const restore = field.value !== typing.value && ! typing.composing;
			if ( restore ) {
				field.value = typing.value;
			}
			if ( wasFocused && document.activeElement !== field ) {
				field.focus( { preventScroll: true } );
			}
			if ( wasFocused && ( restore || field !== typed ) ) {
				field.setSelectionRange( typing.start ?? field.value.length, typing.end ?? field.value.length );
			}
		} ),
		*prefetch( event ) {
			const link = event.target.closest?.( 'a[href]' );
			if (
				! link ||
				link.origin !== window.location.origin ||
				link.href === window.location.href
			) {
				return;
			}
			if ( isEntryLink( link ) ) {
				// Every entry is a server render, so a pointer sweeping across the wall must not ask for each tile it
				// crosses: it has to rest (DWELL) on one. A keyboard focus or a touch is already a decision: at once.
				// Someone saving data gets no guesses: the entry is fetched when it is opened.
				if ( window.navigator.connection?.saveData ) {
					return;
				}
				const start = () => {
					dwellHref = '';
					// Start fetching at once; build the router's page when the browser is idle.
					fetchEntry( link.href ).catch( () => entries.delete( link.href ) );
					prepareSoon( link.href );
				};
				if ( 'focusin' === event.type || 'mouse' !== event.pointerType ) {
					start();
				} else if ( dwellHref !== link.href ) {
					cancelDwell();
					dwellHref = link.href;
					dwellPost = postOf( link );
					dwell = window.setTimeout( start, DWELL );
				}
				return;
			}
			if ( link.closest( FILTER_LINK ) ) {
				const { actions: routerActions } = yield router();
				yield routerActions.prefetch( link.href );
			}
		},
		// The pointer left the tile it was resting on before it rested long enough.
		cancelPrefetch( event ) {
			if ( dwellHref && ! dwellPost?.contains( event.relatedTarget ) ) {
				cancelDwell();
			}
		},
		*openEntry( href, replace = false ) {
			if ( opening ) {
				return;
			}
			opening = true;
			try {
				yield actions.showEntry( href, replace );
			} finally {
				opening = false;
			}
			if ( closeQueued ) {
				closeQueued = false;
				actions.closeEntry();
			}
		},
		*showEntry( href, replace ) {
			let isReady = false;
			try {
				isReady = yield prepareEntry( href );
			} catch {}
			if ( ! isReady ) {
				window.location.assign( href );
				return;
			}
			const { actions: routerActions } = yield router();
			const options = { replace, loadingAnimation: false, initiator: 'nop-indieweb/entry' };
			document.documentElement.classList.remove( 'nop-entry-closing' );
			state.entryUrl = href;
			// The post grows into the entry: it carries the transition's name until the entry takes it.
			// Stepping between entries swaps at once.
			const tile = replace ? null : postOf( opener );
			if ( tile && document.startViewTransition && ! reducedMotion() ) {
				tile.style.viewTransitionName = 'nop-entry';
				const transition = document.startViewTransition( async () => {
					tile.style.viewTransitionName = '';
					// The dimmed wall is in place for the transition's new picture, so it fades with the morph rather than after it.
					document.documentElement.classList.add( 'nop-entry-open' );
					await routerActions.navigate( href, options );
					markKind();
					namePanel( 'nop-entry' );
				} );
				transition.finished.finally( () => namePanel( '' ) );
				yield transition.updateCallbackDone;
			} else {
				yield routerActions.navigate( href, options );
			}
			markKind();
			// Have the neighbours waiting.
			[ -1, 1 ].forEach( ( step ) => {
				const link = neighbour( step );
				if ( link ) {
					prepareSoon( link.href );
				}
			} );
		},
		*stepEntry( step ) {
			const link = neighbour( step );
			if ( ! state.entryOpen || ! link ) {
				return;
			}
			opener = link;
			yield actions.openEntry( link.href, true );
		},
		previousEntry() {
			return actions.stepEntry( -1 );
		},
		nextEntry() {
			return actions.stepEntry( 1 );
		},
		// A link to a spot in this entry (a #respond) scrolls there inside the panel,
		// opening the reply form if that is where it points. The address keeps no hash, so Close still returns to the wall.
		entryLink: withSyncEvent( ( event ) => {
			const link = event.target.closest( 'a[href*="#"]' );
			if (
				! isPlainClick( event, link ) ||
				link.href.split( '#' )[ 0 ] !== state.entryUrl.split( '#' )[ 0 ]
			) {
				return;
			}
			event.preventDefault();
			const target = document.getElementById( decodeURIComponent( link.hash.slice( 1 ) ) );
			const details = target?.closest( 'details' ) ?? target?.querySelector?.( 'details' );
			if ( details ) {
				details.open = true;
			}
			( details ?? target )?.scrollIntoView( { block: 'nearest', behavior: reducedMotion() ? 'instant' : 'smooth' } );
			( details?.querySelector( 'textarea, input' ) ?? target )?.focus?.( { preventScroll: true } );
		} ),
		// The panel goes at once (morphing back into its tile where it can); the wall catches up underneath.
		closeEntry() {
			if ( opening ) {
				closeQueued = true;
				return;
			}
			if ( ! state.entryOpen ) {
				return;
			}
			const root = document.documentElement;
			const tile = postOf( opener );
			// The closing picture: no panel, no controls, no scrim (overlay.css), and the post carrying the panel's name, so
			// the view transition morphs the panel home and cross-fades the scrim away in one composited animation.
			const hide = () => {
				namePanel( '' );
				root.classList.add( 'nop-entry-closing' );
				if ( tile ) {
					tile.scrollIntoView( { block: 'nearest' } );
					tile.style.viewTransitionName = 'nop-entry';
				}
			};
			if ( document.startViewTransition && ! reducedMotion() ) {
				if ( tile ) {
					namePanel( 'nop-entry' );
				}
				document.startViewTransition( hide ).finished.finally( () => {
					if ( tile ) {
						tile.style.viewTransitionName = '';
					}
					// The router may have shown the wall before the closing picture was taken; clear the state here too.
					if ( ! state.entryOpen ) {
						root.classList.remove( 'nop-entry-closing' );
					}
				} );
			} else {
				hide();
				if ( tile ) {
					tile.style.viewTransitionName = '';
				}
			}
			// The router then shows the wall; holdFocus clears the closing state once the entry is gone.
			window.history.back();
		},
		// The dimmed wall around the panel: it is inert, so a click there lands outside the entry. Only a click that
		// began there too: a press inside the entry that ends outside it (a selection dragged past its edge, or the
		// panel shrinking under the pointer) is not a click on the wall.
		closeOnScrim( event ) {
			// The previous and next arrows sit outside the panel but are part of the entry, and so is core's lightbox (attached to <body>).
			const inEntry = ( node ) => node?.closest?.( '.nop-entry, .nop-entry-nav, .wp-lightbox-overlay' );
			if ( state.entryOpen && ! inEntry( event.target ) && ! inEntry( pressedAt ) ) {
				actions.closeEntry();
			}
		},
		closeOnEscape( event ) {
			// An open lightbox (core's Image lightbox, a modal) has the keys: Escape closes it and the arrows step its gallery.
			// The lightbox may close itself first, so a key pressed inside it counts too.
			// Escape in a field leaves the field first (a second press closes), so a half-written reply is not lost to a stray key.
			if ( 'Escape' === event.key && isTyping( event ) && state.entryOpen ) {
				event.target.blur?.();
				return;
			}
			if ( ! ( state.entryOpen || opening ) || isTyping( event ) || lightboxOpenAtKey || event.target.closest?.( '.wp-lightbox-overlay' ) || document.querySelector( 'dialog:modal, .wp-lightbox-overlay.active' ) ) {
				return;
			}
			if ( 'Escape' === event.key ) {
				// A sheet open over the entry (a Details marked data-nop-sheet: a story's conversation) closes first.
				const sheet = document.querySelector( 'body > .nop-entry details[data-nop-sheet][open]' );
				if ( sheet ) {
					sheet.open = false;
					sheet.querySelector( 'summary' )?.focus();
					return;
				}
				actions.closeEntry();
				return;
			}
			// An entry with several photos steps through them first, and on to the next entry only from its last (or first) photo.
			const back = 'ArrowLeft' === event.key;
			if ( ! back && 'ArrowRight' !== event.key ) {
				return;
			}
			const photo = document.querySelector( `.nop-entry .nop-photos.has-several .nop-photos__${ back ? 'previous' : 'next' }:not(:disabled)` );
			if ( photo ) {
				photo.click();
			} else if ( back ) {
				actions.previousEntry();
			} else {
				actions.nextEntry();
			}
		},
	},
	callbacks: {
		/**
		 * Runs on the wall: while an entry is open the page behind is still and
		 * inert, focus starts on the entry's Close button, and returns to the
		 * link it came from afterwards.
		 */
		holdFocus() {
			const open = state.entryOpen;
			document.documentElement.classList.toggle(
				'nop-entry-open',
				open
			);
			const site = document.querySelector( '.wp-site-blocks' );
			if ( site ) {
				site.inert = open;
			}
			if ( ! open ) {
				document.documentElement.classList.remove( 'nop-entry-closing' );
			}
			markKind();
			window.requestAnimationFrame( () => {
				if ( open ) {
					document
						.querySelector(
							'body > .nop-entry-nav .nop-entry__close :is(button, a)'
						)
						// Focus for keyboards and screen readers, without a ring after a click.
						?.focus( { focusVisible: false } );
				} else if ( opener ) {
					opener.focus( { preventScroll: true } );
					opener = null;
				}
			} );
		},
	},
} );
