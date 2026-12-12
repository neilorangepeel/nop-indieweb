<?php
declare( strict_types=1 );

namespace NOP\IndieWeb\Browse;

// Prevent direct file access.
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

use NOP\IndieWeb\Kind\From_Taxonomy;
use NOP\IndieWeb\Kind\Kind_Taxonomy;
use NOP\IndieWeb\Kind\Logbook;

/**
 * Filters on the Logbook, combined in its address so a view can be shared or
 * bookmarked: ?kind=photo,note (any of these kinds), ?tag=black-and-white,belfast
 * (core's tag query: any of these topics) and ?q=… (a search). They narrow the
 * main query, so the theme's Query Loop (inherit) shows the result and core's
 * Query Total counts it.
 *
 * The furniture is core blocks a theme places: a Terms Query of kinds or tags
 * (its Term Name links become toggles: on the current view, adding or removing
 * that term, aria-current when on) and a Search block with the class
 * `nop-wall-search` (it searches the current view, as ?q=, keeping the other
 * filters), and a Paragraph with `nop-wall-all-kinds` links to every kind, keeping
 * the rest. Browse swaps the wall in place as they change. A Group with the
 * class `nop-wall-status` becomes a live region, so the new count is read out,
 * and anything with `nop-wall-clear` links to the unfiltered Logbook and shows
 * only when something is filtered.
 */
final class Wall_Filters {

	public const KIND   = 'kind';
	public const SEARCH = 'q';
	// Words kept from earlier searches (Enter keeps what was typed): each a chip, all of them searched together.
	public const WORDS  = 'words';
	// A year or a month (?when=2012, ?when=2012-05) and a day of the year (?on=12-12: that day in every year).
	public const WHEN = 'when';
	public const DAY  = 'on';
	// Where it was first posted (?from=twitter,swarm: any of these), the nop_from taxonomy.
	public const FROM = 'from';

	public function register(): void {
		add_filter( 'query_vars', fn( $vars ) => array_merge( $vars, [ self::KIND, self::SEARCH, self::WORDS, self::WHEN, self::DAY, self::FROM ] ) );
		add_action( 'pre_get_posts', [ $this, 'narrow' ], 20 );
		add_filter( 'render_block_core/term-name', [ $this, 'toggle' ], 10, 3 );
		add_filter( 'render_block_core/search', [ $this, 'search_form' ], 10, 2 );
		add_filter( 'render_block_core/group', [ $this, 'mark' ], 10, 2 );
		add_filter( 'render_block_core/paragraph', [ $this, 'mark' ], 10, 2 );
		add_filter( 'render_block_core/buttons', [ $this, 'mark' ], 10, 2 );
		add_filter( 'render_block_core/post-terms', [ $this, 'topics' ], 10, 2 );
		add_filter( 'render_block_core/query-total', [ $this, 'total' ], 10, 2 );
		add_action( 'save_post_post', [ self::class, 'forget_counts' ] );
		add_action( 'deleted_post', [ self::class, 'forget_counts' ] );
		add_action( 'set_object_terms', [ self::class, 'forget_counts' ] );
	}

	/** @return string[] The kinds chosen (logbook kinds only). */
	public static function kinds(): array {
		$asked = array_filter( array_map( 'sanitize_key', explode( ',', (string) get_query_var( self::KIND ) ) ) );
		return array_values( array_intersect( $asked, Logbook::kinds() ) );
	}

	/** @return string[] Where from (nop_from slugs) chosen. */
	public static function from(): array {
		$asked = array_filter( array_map( 'sanitize_key', explode( ',', (string) get_query_var( self::FROM ) ) ) );
		return array_values( array_intersect( $asked, array_keys( From_Taxonomy::names() ) ) );
	}

	/** @return string[] The topics (tag slugs) chosen. */
	public static function tags(): array {
		return array_values( array_filter( array_map( 'sanitize_title', preg_split( '/[,+ ]/', (string) get_query_var( 'tag' ) ) ?: [] ) ) );
	}

	/** @return string[] The words kept as chips. */
	public static function words(): array {
		$words = array_map( static fn( $w ) => trim( sanitize_text_field( $w ) ), explode( ',', (string) get_query_var( self::WORDS ) ) );
		return array_values( array_unique( array_filter( $words, static fn( $w ) => '' !== $w ) ) );
	}

	/** The year or month chosen: "2012" or "2012-05", or none. */
	public static function when(): string {
		$when = (string) get_query_var( self::WHEN );
		return preg_match( '/^(19|20)\d\d(-(0[1-9]|1[0-2]))?$/', $when ) ? $when : '';
	}

	/** The day of the year chosen, "12-12" (every 12 December), or none. */
	public static function day(): string {
		$day = (string) get_query_var( self::DAY );
		return preg_match( '/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/', $day ) ? $day : '';
	}

	/** Everything searched for: the kept words and what is in the field now. */
	public static function terms(): string {
		return trim( implode( ' ', self::words() ) . ' ' . self::search() );
	}

	public static function search(): string {
		return trim( sanitize_text_field( (string) get_query_var( self::SEARCH ) ) );
	}

	public static function active(): bool {
		return Logbook::is_logbook() && ( self::kinds() || self::tags() || self::from() || '' !== self::terms() || '' !== self::when() || '' !== self::day() );
	}

	/** The current view's address with one filter changed (and back to page one). */
	public static function url( array $change ): string {
		$args = array_filter(
			array_merge(
				[
					self::KIND   => implode( ',', self::kinds() ),
					// Topics combine as all of them (core reads "a+b" as both): cross-referencing narrows.
					'tag'        => implode( '+', self::tags() ),
					self::WORDS  => implode( ',', self::words() ),
					self::SEARCH => self::search(),
					self::WHEN   => self::when(),
					self::DAY    => self::day(),
					self::FROM   => implode( ',', self::from() ),
				],
				$change
			),
			static fn( $v ) => '' !== $v
		);
		// Commas stay readable in the address (?kind=note,photo).
		return str_replace( [ '%2C', '%2B' ], [ ',', '+' ], add_query_arg( array_map( 'rawurlencode', $args ), Logbook::url() ) );
	}

	/** The Logbook shows the chosen kinds only; a search on it searches it. */
	public function narrow( \WP_Query $query ): void {
		if ( is_admin() || ! $query->is_main_query() || ! $query->get( Logbook::QUERY_VAR ) ) {
			return;
		}
		// The chosen kinds, or every Logbook kind (as Logbook::widen() set it), so another filter never lets in the rest.
		$tax = [ [ 'taxonomy' => Kind_Taxonomy::TAXONOMY, 'field' => 'slug', 'terms' => self::kinds() ?: Logbook::kinds() ] ];
		if ( self::from() ) {
			$tax[] = [ 'taxonomy' => From_Taxonomy::TAXONOMY, 'field' => 'slug', 'terms' => self::from() ];
		}
		$query->set( 'tax_query', $tax );
		if ( '' !== self::terms() ) {
			// As ?q= and ?w=, not ?s=: a search would turn the Logbook into the search results page.
			$query->set( 's', self::terms() );
		}
		$date = self::date_query( self::when(), self::day() );
		if ( $date ) {
			$query->set( 'date_query', $date );
		}
	}

	/** A date_query for a year or month ("2012", "2012-05") and a day of the year ("12-12"); empty for neither. */
	private static function date_query( string $when, string $day ): array {
		$date = [];
		if ( '' !== $when ) {
			$date['year'] = (int) substr( $when, 0, 4 );
			if ( 7 === strlen( $when ) ) {
				$date['month'] = (int) substr( $when, 5, 2 );
			}
		}
		if ( '' !== $day ) {
			$date['month'] = (int) substr( $day, 0, 2 );
			$date['day']   = (int) substr( $day, 3, 2 );
		}
		return $date ? [ $date ] : [];
	}

	/** A kind or topic in a Terms Query on the Logbook toggles that filter. */
	public function toggle( string $content, array $block, \WP_Block $instance ): string {
		$taxonomy = (string) ( $instance->context['taxonomy'] ?? '' );
		$term     = get_term( (int) ( $instance->context['termId'] ?? 0 ), $taxonomy );
		if ( ! Logbook::is_logbook() || ! $term instanceof \WP_Term || ! in_array( $taxonomy, [ Kind_Taxonomy::TAXONOMY, 'post_tag', From_Taxonomy::TAXONOMY ], true ) ) {
			return $content;
		}
		// A kind that has a section of its own (Photos, Blog) keeps its link there.
		if ( Kind_Taxonomy::TAXONOMY === $taxonomy && ! in_array( $term->slug, Logbook::kinds(), true ) ) {
			return $content;
		}
		$key    = [ Kind_Taxonomy::TAXONOMY => self::KIND, From_Taxonomy::TAXONOMY => self::FROM ][ $taxonomy ] ?? 'tag';
		$chosen = [ Kind_Taxonomy::TAXONOMY => self::kinds(), From_Taxonomy::TAXONOMY => self::from() ][ $taxonomy ] ?? self::tags();
		$on     = in_array( $term->slug, $chosen, true );
		$next   = $on ? array_diff( $chosen, [ $term->slug ] ) : array_merge( $chosen, [ $term->slug ] );
		$p      = new \WP_HTML_Tag_Processor( $content );
		if ( ! $p->next_tag( [ 'tag_name' => 'a' ] ) ) {
			return $content;
		}
		$p->set_attribute( 'href', self::url( [ $key => implode( 'tag' === $key ? '+' : ',', $next ) ] ) );
		$p->set_attribute( 'rel', 'nofollow' );
		// How many entries this choice holds among the others: a kind, its own entries with the chosen topics; a topic, the
		// wall with it added: a choice that would leave nothing is marked, so it can step back rather than lead to an empty wall.
		// Counted against the chips only, not what is still being typed: the pills are the next choices, and they are
		// what typing points at (a typed "Exercise" finds no text, but must not fade the Exercise pill it names).
		$words = implode( ' ', self::words() );
		// Every pill's count comes from one grouped count per view (see counts()), not a query per pill.
		// A kind or a place of origin counts among the others of its row left open (choosing two widens); a topic, added.
		if ( Kind_Taxonomy::TAXONOMY === $taxonomy ) {
			$count = self::counts( $taxonomy, [], self::tags(), $words, self::when(), self::day(), self::from() )[ $term->slug ] ?? 0;
		} elseif ( From_Taxonomy::TAXONOMY === $taxonomy ) {
			$count = self::counts( $taxonomy, self::kinds(), self::tags(), $words, self::when(), self::day() )[ $term->slug ] ?? 0;
		} else {
			$count = $on ? self::count( self::kinds(), self::tags(), $words, self::when(), self::day(), self::from() ) : ( self::counts( $taxonomy, self::kinds(), self::tags(), $words, self::when(), self::day(), self::from() )[ $term->slug ] ?? 0 );
		}
		if ( $on ) {
			$p->set_attribute( 'aria-current', 'true' );
			$p->add_class( 'is-current' );
		} elseif ( 0 === $count ) {
			$p->add_class( 'is-empty' );
			$p->set_attribute( 'aria-disabled', 'true' );
			$p->set_attribute( 'tabindex', '-1' );
		}
		$html = $p->get_updated_html();
		return (string) preg_replace( '#</a>#', '<span class="nop-wall-count">' . esc_html( number_format_i18n( $count ) ) . '</span></a>', $html, 1 );
	}

	/**
	 * How many Logbook entries match these kinds (any of them; none = every Logbook kind), topics (all of them) and
	 * search. Kept for a day for the plain views (see kept(); forgotten whenever a post is saved or deleted); the rest are counted afresh.
	 *
	 * @param string[] $kinds Kind slugs.
	 * @param string[] $tags  Tag slugs.
	 * @param string   $terms Words searched for, or none.
	 * @param string   $when  A year or month, or none.
	 * @param string   $day   A day of the year, or none.
	 * @param string[] $from  Where from (nop_from slugs: any of them), or none.
	 */
	public static function count( array $kinds, array $tags, string $terms = '', string $when = '', string $day = '', array $from = [] ): int {
		sort( $kinds );
		sort( $tags );
		sort( $from );
		$key = 'nop_wall_count_' . md5( wp_json_encode( [ $kinds, $tags, $terms, $when, $day, $from, (int) get_option( 'nop_wall_counts_version', 0 ) ] ) );
		static $seen = [];
		if ( isset( $seen[ $key ] ) ) {
			return $seen[ $key ];
		}
		$kept   = self::kept( $kinds, $tags, $terms, $when, $day, $from );
		$cached = $kept ? get_transient( $key ) : false;
		if ( false !== $cached ) {
			return $seen[ $key ] = (int) $cached;
		}
		$count = (int) ( new \WP_Query( self::args( $kinds, $tags, $terms, $when, $day, $from ) + [ 'posts_per_page' => 1 ] ) )->found_posts;
		if ( $kept ) {
			set_transient( $key, $count, DAY_IN_SECONDS );
		}
		return $seen[ $key ] = $count;
	}

	/**
	 * How many of the entries matching these kinds, topics and search carry each term of a taxonomy, by slug: every pill's
	 * count for a view in one grouped query (a topic pill's count is the wall with that topic added, which is the wall's
	 * entries carrying it). Kept like count().
	 *
	 * @param string   $taxonomy post_tag or the kind taxonomy.
	 * @param string[] $kinds    Kind slugs.
	 * @param string[] $tags     Tag slugs.
	 * @param string   $terms    Words searched for, or none.
	 * @param string   $when     A year or month, or none.
	 * @param string   $day      A day of the year, or none.
	 * @param string[] $from     Where from (nop_from slugs: any of them), or none.
	 * @return array<string, int>
	 */
	public static function counts( string $taxonomy, array $kinds, array $tags, string $terms = '', string $when = '', string $day = '', array $from = [] ): array {
		sort( $kinds );
		sort( $tags );
		sort( $from );
		$key = 'nop_wall_counts_' . md5( wp_json_encode( [ $taxonomy, $kinds, $tags, $terms, $when, $day, $from, (int) get_option( 'nop_wall_counts_version', 0 ) ] ) );
		static $seen = [];
		if ( isset( $seen[ $key ] ) ) {
			return $seen[ $key ];
		}
		$kept   = self::kept( $kinds, $tags, $terms, $when, $day, $from );
		$cached = $kept ? get_transient( $key ) : false;
		if ( is_array( $cached ) ) {
			return $seen[ $key ] = $cached;
		}
		$ids    = ( new \WP_Query( self::args( $kinds, $tags, $terms, $when, $day, $from ) + [ 'posts_per_page' => -1, 'no_found_rows' => true ] ) )->posts;
		$counts = [];
		if ( $ids ) {
			global $wpdb;
			$rows = $wpdb->get_results(
				$wpdb->prepare(
					"SELECT t.slug, COUNT(*) AS n FROM {$wpdb->term_relationships} tr
					INNER JOIN {$wpdb->term_taxonomy} tt ON tt.term_taxonomy_id = tr.term_taxonomy_id
					INNER JOIN {$wpdb->terms} t ON t.term_id = tt.term_id
					WHERE tt.taxonomy = %s AND tr.object_id IN (" . implode( ',', array_map( 'intval', $ids ) ) . ')
					GROUP BY t.slug',
					$taxonomy
				)
			);
			foreach ( $rows as $row ) {
				$counts[ (string) $row->slug ] = (int) $row->n;
			}
		}
		if ( $kept ) {
			set_transient( $key, $counts, DAY_IN_SECONDS );
		}
		return $seen[ $key ] = $counts;
	}

	/**
	 * How many entries matching these filters fall in each year (2012 => n), or, given a year, in each of its months
	 * (5 => n): the Logbook's years and months. Kept like count().
	 *
	 * @param string[] $kinds Kind slugs.
	 * @param string[] $tags  Tag slugs.
	 * @param string   $terms Words searched for, or none.
	 * @param string   $year  A year to count by month, or none to count by year.
	 * @param string   $day   A day of the year, or none.
	 * @param string[] $from  Where from (nop_from slugs: any of them), or none.
	 * @return array<int, int>
	 */
	public static function periods( array $kinds, array $tags, string $terms = '', string $year = '', string $day = '', array $from = [] ): array {
		sort( $kinds );
		sort( $tags );
		sort( $from );
		$key = 'nop_wall_periods_' . md5( wp_json_encode( [ $kinds, $tags, $terms, $year, $day, $from, (int) get_option( 'nop_wall_counts_version', 0 ) ] ) );
		static $seen = [];
		if ( isset( $seen[ $key ] ) ) {
			return $seen[ $key ];
		}
		$kept   = self::kept( $kinds, $tags, $terms, $year, $day, $from );
		$cached = $kept ? get_transient( $key ) : false;
		if ( is_array( $cached ) ) {
			return $seen[ $key ] = $cached;
		}
		$ids     = ( new \WP_Query( self::args( $kinds, $tags, $terms, $year, $day, $from ) + [ 'posts_per_page' => -1, 'no_found_rows' => true ] ) )->posts;
		$periods = [];
		if ( $ids ) {
			global $wpdb;
			// SUBSTRING rather than YEAR()/MONTH(), so it reads the same on MySQL and on Studio's SQLite.
			$at   = '' === $year ? 1 : 6;
			$len  = '' === $year ? 4 : 2;
			$rows = $wpdb->get_results(
				$wpdb->prepare(
					"SELECT SUBSTRING(post_date, %d, %d) AS period, COUNT(*) AS n FROM {$wpdb->posts}
					WHERE ID IN (" . implode( ',', array_map( 'intval', $ids ) ) . ')
					GROUP BY period',
					$at,
					$len
				)
			);
			foreach ( $rows as $row ) {
				$periods[ (int) $row->period ] = (int) $row->n;
			}
			ksort( $periods );
		}
		if ( $kept ) {
			set_transient( $key, $periods, DAY_IN_SECONDS );
		}
		return $seen[ $key ] = $periods;
	}

	/**
	 * Whether a view's counts are kept: the plain views, with no search (any kinds, a closed set; or one real topic with
	 * at most one kind). Anything more is free combination or free text from the address, and storing each would let
	 * any visitor write rows at will.
	 */
	private static function kept( array $kinds, array $tags, string $terms, string $when = '', string $day = '', array $from = [] ): bool {
		if ( '' !== $terms ) {
			return false;
		}
		// Beyond the kinds, one more choice at most (a real topic, a date, or one place of origin: each a closed set) with
		// at most one kind: combinations of them multiply.
		$more = count( $tags ) + count( $from ) + ( '' !== $when ? 1 : 0 ) + ( '' !== $day ? 1 : 0 );
		if ( 0 === $more ) {
			return true;
		}
		return 1 === $more && count( $kinds ) < 2 && ( ! $tags || get_term_by( 'slug', $tags[0], 'post_tag' ) );
	}

	/** The WP_Query arguments for Logbook entries of these kinds (none = every Logbook kind), with all these topics, matching this search. */
	private static function args( array $kinds, array $tags, string $terms, string $when = '', string $day = '', array $from = [] ): array {
		$args = [
			'post_type'              => 'post',
			'post_status'            => 'publish',
			'fields'                 => 'ids',
			'ignore_sticky_posts'    => true,
			'update_post_meta_cache' => false,
			'update_post_term_cache' => false,
			'tax_query'              => [ [ 'taxonomy' => Kind_Taxonomy::TAXONOMY, 'field' => 'slug', 'terms' => $kinds ?: Logbook::kinds() ] ],
			// Match takes stay off the wall, so they stay out of its counts too.
			'meta_query'             => [ Logbook::not_a_take() ],
		];
		if ( $from ) {
			$args['tax_query'][] = [ 'taxonomy' => From_Taxonomy::TAXONOMY, 'field' => 'slug', 'terms' => $from ];
		}
		if ( $tags ) {
			$args['tag_slug__and'] = $tags;
		}
		if ( '' !== $terms ) {
			$args['s'] = $terms;
		}
		$date = self::date_query( $when, $day );
		if ( $date ) {
			$args['date_query'] = $date;
		}
		return $args;
	}

	/** Saving or deleting a post forgets every count (a new version in the keys). */
	public static function forget_counts(): void {
		// Autoloaded: every wall view reads it to build its cache keys.
		update_option( 'nop_wall_counts_version', (int) get_option( 'nop_wall_counts_version', 0 ) + 1, true );
	}

	/** The kept words, chosen kinds and topics as chips (a Paragraph with the class nop-wall-chips): each a link that drops it. */
	private function chips(): string {
		$out = '';
		foreach ( self::words() as $word ) {
			$out .= $this->chip( '“' . $word . '”', self::url( [ self::WORDS => implode( ',', array_diff( self::words(), [ $word ] ) ) ] ) );
		}
		foreach ( self::kinds() as $slug ) {
			$term  = get_term_by( 'slug', $slug, Kind_Taxonomy::TAXONOMY );
			$out  .= $this->chip( $term ? $term->name : $slug, self::url( [ self::KIND => implode( ',', array_diff( self::kinds(), [ $slug ] ) ) ] ) );
		}
		foreach ( self::tags() as $slug ) {
			$term  = get_term_by( 'slug', $slug, 'post_tag' );
			$out  .= $this->chip( '#' . ( $term ? $term->name : $slug ), self::url( [ 'tag' => implode( '+', array_diff( self::tags(), [ $slug ] ) ) ] ) );
		}
		foreach ( self::from() as $slug ) {
			/* translators: %s: where an entry was first posted, e.g. "Twitter" */
			$out .= $this->chip( sprintf( __( 'From %s', 'nop-indieweb' ), From_Taxonomy::names()[ $slug ] ), self::url( [ self::FROM => implode( ',', array_diff( self::from(), [ $slug ] ) ) ] ) );
		}
		if ( '' !== self::when() ) {
			$out .= $this->chip( self::when_label( self::when() ), self::url( [ self::WHEN => '' ] ) );
		}
		if ( '' !== self::day() ) {
			$out .= $this->chip( self::day_label( self::day() ), self::url( [ self::DAY => '' ] ) );
		}
		return $out;
	}

	/** "2012", or "May 2012" for a month. */
	public static function when_label( string $when ): string {
		return 7 === strlen( $when ) ? wp_date( 'F Y', (int) strtotime( $when . '-01 12:00 UTC' ), new \DateTimeZone( 'UTC' ) ) : $when;
	}

	/** "On 12 December": a day in every year. */
	public static function day_label( string $day ): string {
		/* translators: %s: a day of the year, e.g. "12 December" */
		return sprintf( __( 'On %s', 'nop-indieweb' ), wp_date( 'j F', (int) strtotime( '2000-' . $day . ' 12:00 UTC' ), new \DateTimeZone( 'UTC' ) ) );
	}

	private function chip( string $label, string $href ): string {
		/* translators: %s: a filter, e.g. "Photo" or "#Belfast" */
		return '<a class="nop-wall-chip" rel="nofollow" href="' . esc_url( $href ) . '" aria-label="' . esc_attr( sprintf( __( 'Remove %s', 'nop-indieweb' ), $label ) ) . '">' . esc_html( $label ) . '<span class="nop-wall-chip__x" aria-hidden="true">×</span></a>';
	}

	/** On the Logbook at rest, Query Total says how many entries there are ("1,718 entries"). */
	public function total( string $content, array $block ): string {
		if ( ! Logbook::is_logbook() || self::active() ) {
			return $content;
		}
		global $wp_query;
		$n = (int) $wp_query->found_posts;
		/* translators: %s: number of entries */
		$text = sprintf( _n( '%s entry', '%s entries', $n, 'nop-indieweb' ), number_format_i18n( $n ) );
		return (string) preg_replace( '#(<div\b[^>]*>).*?(</div>)#s', '${1}' . esc_html( $text ) . '$2', $content, 1 );
	}

	/** A Search block with the class nop-wall-search searches the current view. */
	public function search_form( string $content, array $block ): string {
		if ( ! Logbook::is_logbook() || ! str_contains( (string) ( $block['attrs']['className'] ?? '' ), 'nop-wall-search' ) ) {
			return $content;
		}
		$p = new \WP_HTML_Tag_Processor( $content );
		if ( $p->next_tag( [ 'tag_name' => 'form' ] ) ) {
			$p->set_attribute( 'action', Logbook::url() );
			$p->set_attribute( 'data-wp-on--input', 'actions.searchWall' );
			$p->set_attribute( 'data-wp-on--submit', 'actions.searchWall' );
		}
		while ( $p->next_tag( [ 'tag_name' => 'input' ] ) ) {
			if ( 's' === $p->get_attribute( 'name' ) ) {
				$p->set_attribute( 'name', self::SEARCH );
				$p->set_attribute( 'value', self::search() );
				$p->set_attribute( 'autocomplete', 'off' );
				// With chips in the field, its placeholder says it takes more.
				if ( self::kinds() || self::tags() || self::from() || self::words() || '' !== self::when() || '' !== self::day() ) {
					$p->set_attribute( 'placeholder', __( 'Add more…', 'nop-indieweb' ) );
				}
			}
		}
		$hidden = '';
		foreach ( [ self::KIND => implode( ',', self::kinds() ), 'tag' => implode( '+', self::tags() ), self::WORDS => implode( ',', self::words() ), self::WHEN => self::when(), self::DAY => self::day(), self::FROM => implode( ',', self::from() ) ] as $name => $value ) {
			if ( '' !== $value ) {
				$hidden .= '<input type="hidden" name="' . esc_attr( $name ) . '" value="' . esc_attr( $value ) . '">';
			}
		}
		return (string) preg_replace( '#</form>#', $hidden . '</form>', $p->get_updated_html(), 1 );
	}

	/** A post's topics (a Post Terms block of tags with the class nop-wall-tags) open the Logbook filtered to that topic, wherever they are shown. */
	public function topics( string $content, array $block ): string {
		if ( 'post_tag' !== ( $block['attrs']['term'] ?? '' ) || ! str_contains( (string) ( $block['attrs']['className'] ?? '' ), 'nop-wall-tags' ) ) {
			return $content;
		}
		$p = new \WP_HTML_Tag_Processor( $content );
		while ( $p->next_tag( [ 'tag_name' => 'a' ] ) ) {
			$slug = basename( (string) wp_parse_url( (string) $p->get_attribute( 'href' ), PHP_URL_PATH ) );
			if ( '' !== $slug ) {
				$p->set_attribute( 'href', add_query_arg( 'tag', rawurlencode( $slug ), Logbook::url() ) );
			}
		}
		return $p->get_updated_html();
	}

	/** The status line becomes a live region; Clear shows only when something is filtered. */
	public function mark( string $content, array $block ): string {
		$class = (string) ( $block['attrs']['className'] ?? '' );
		// The bar itself: its drawer opens while it is in use (browse.js keeps the state across the wall's swaps). The
		// store is named in each directive, as the bar can sit outside the wall's own interactive region.
		if ( preg_match( '/\bnop-wall-filters\b/', $class ) ) {
			if ( ! Browse::is_wall() ) {
				return $content; // No wall script here: the drawer opens on focus alone (CSS :focus-within).
			}
			$p = new \WP_HTML_Tag_Processor( $content );
			if ( $p->next_tag() ) {
				$p->set_attribute( 'data-wp-class--is-open', 'nop-indieweb/browse::state.filtersOpen' );
				$p->set_attribute( 'data-wp-on--focusin', 'nop-indieweb/browse::actions.openFilters' );
				$p->set_attribute( 'data-wp-on--focusout', 'nop-indieweb/browse::actions.leaveFilters' );
				$p->set_attribute( 'data-wp-on--keydown', 'nop-indieweb/browse::actions.filterKeys' );
				$p->set_attribute( 'data-wp-on--mousedown', 'nop-indieweb/browse::actions.holdFilters' );
				$p->set_attribute( 'data-wp-on-document--click', 'nop-indieweb/browse::actions.outsideFilters' );
				return $p->get_updated_html();
			}
			return $content;
		}
		// Shuffle: one entry at random from the view as it stands (core sends any view with ?random to one of its posts,
		// WordPress 7.2+). Gone where core can't do it, and on a search, which core never randomises.
		if ( preg_match( '/\bnop-wall-shuffle\b/', $class ) ) {
			if ( ! function_exists( 'wp_is_random_content_redirect_enabled' ) || ! wp_is_random_content_redirect_enabled() || is_search() ) {
				return '';
			}
			$p = new \WP_HTML_Tag_Processor( $content );
			if ( $p->next_tag( [ 'tag_name' => 'a' ] ) ) {
				$p->set_attribute( 'href', add_query_arg( 'random', '', Logbook::is_logbook() ? self::url( [] ) : get_pagenum_link( 1, false ) ) );
				$p->set_attribute( 'rel', 'nofollow' );
			}
			return $p->get_updated_html();
		}
		if ( ! Logbook::is_logbook() || ! preg_match( '/\bnop-wall-(status|clear|all-kinds|chips|applied|idle|summary)\b/', $class, $m ) ) {
			return $content;
		}
		$p = new \WP_HTML_Tag_Processor( $content );
		if ( ! $p->next_tag() ) {
			return $content;
		}
		// The count at the line's end: "1,718 entries" (Query Total in nop-wall-idle) while nothing is applied, "6 of 1,718"
		// (nop-wall-summary) while something is. (nop-wall-applied: a Group shown only while something is applied.)
		if ( 'applied' === $m[1] ) {
			return self::active() ? $content : '';
		}
		if ( 'idle' === $m[1] ) {
			return self::active() ? '' : $content;
		}
		// "6 of 1,718": the wall's count against the whole Logbook, read out as it changes.
		if ( 'summary' === $m[1] ) {
			if ( ! self::active() ) {
				return '';
			}
			global $wp_query;
			/* translators: 1: entries shown, 2: all Logbook entries */
			$text = sprintf( __( '%1$s of %2$s', 'nop-indieweb' ), number_format_i18n( (int) $wp_query->found_posts ), number_format_i18n( self::count( [], [] ) ) );
			$p->set_attribute( 'role', 'status' );
			$p->set_attribute( 'aria-live', 'polite' );
			return (string) preg_replace( '#(<p\b[^>]*>)\s*(</p>)#', '${1}' . esc_html( $text ) . '$2', $p->get_updated_html(), 1 );
		}
		if ( 'chips' === $m[1] ) {
			$chips = $this->chips();
			return '' === $chips ? '' : (string) preg_replace( '#(<p\b[^>]*>)\s*(</p>)#', '${1}' . $chips . '$2', $content, 1 );
		}
				if ( 'status' === $m[1] ) {
			$p->set_attribute( 'role', 'status' );
			$p->set_attribute( 'aria-live', 'polite' );
			return $p->get_updated_html();
		}
		// "All" kinds: every kind, keeping the other filters; current when no kind is chosen.
		if ( 'all-kinds' === $m[1] ) {
			if ( $p->next_tag( [ 'tag_name' => 'a' ] ) ) {
				$p->set_attribute( 'href', self::url( [ self::KIND => '' ] ) );
				$p->set_attribute( 'rel', 'nofollow' );
				if ( self::kinds() ) {
					$p->remove_attribute( 'aria-current' );
				} else {
					$p->set_attribute( 'aria-current', 'true' );
				}
			}
			return $p->get_updated_html();
		}
		// Clear all: only when there is more than one thing to clear (one chip's own × does the job).
		if ( count( self::kinds() ) + count( self::tags() ) + count( self::from() ) + count( self::words() ) + ( '' !== self::search() ? 1 : 0 ) + ( '' !== self::when() ? 1 : 0 ) + ( '' !== self::day() ? 1 : 0 ) < 2 ) {
			return '';
		}
		while ( $p->next_tag( [ 'tag_name' => 'a' ] ) ) {
			$p->set_attribute( 'href', Logbook::url() );
		}
		return $p->get_updated_html();
	}
}
