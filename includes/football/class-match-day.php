<?php
declare( strict_types=1 );

namespace NOP\IndieWeb\Football;

use NOP\IndieWeb\Kind\Hashtags;
use NOP\IndieWeb\Kind\Kind_Taxonomy;

// Prevent direct file access.
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Match posts and the takes that belong to them (ROADMAP.md: Match kind).
 *
 * A note with the match hashtag (#UTB), posted within an hour of a Boro
 * kick-off, creates the match post from ESPN's fixture. Every #UTB note
 * posted while that match is on becomes a take: it is linked to the match and
 * stamped with the minute (from the clock, or typed: "67'"). Each take also
 * syncs the match from the feed: score, half-time score, venue and the events
 * (goals, cards, subs), stored on the match post so the record stays on the
 * site. A take that starts with a score ("2-1") sets it when the feed has none.
 * A scheduled job at full time syncs once more and posts the closing take.
 *
 * Data: ESPN's public scoreboard and match summary JSON (site.api.espn.com): free, no key, but unofficial and
 * undocumented, so it could change. The competitions searched for the team's fixture: filter
 * `nop_indieweb_match_leagues`. If the feed fails, nothing starts and #UTB notes stay plain notes; a match already
 * running keeps the minute and score its takes type.
 */
class Match_Day {

	const KIND      = 'match';
	const FULL_TIME = 'nop_indieweb_match_full_time';

	/** Takes are accepted from an hour before kick-off to 150 minutes after it. */
	const BEFORE = HOUR_IN_SECONDS;
	const AFTER  = 150 * MINUTE_IN_SECONDS;

	public function register(): void {
		// After Kind_Taxonomy's mirror (10), so the kind meta is already set.
		add_action( 'set_object_terms', [ $this, 'maybe_take' ], 20, 4 );
		add_action( self::FULL_TIME, [ $this, 'full_time' ] );
	}

	/**
	 * @param int      $object_id Post ID.
	 * @param array    $terms     Terms being set (unused).
	 * @param array    $tt_ids    Term taxonomy IDs (unused).
	 * @param string   $taxonomy  Taxonomy slug.
	 */
	public function maybe_take( int $object_id, array $terms, array $tt_ids, string $taxonomy ): void {
		if ( Kind_Taxonomy::TAXONOMY !== $taxonomy
			|| 'note' !== get_post_meta( $object_id, 'nop_indieweb_post_kind', true )
			|| 'publish' !== get_post_status( $object_id )
			|| get_post_meta( $object_id, 'nop_indieweb_match_id', true ) ) {
			return;
		}

		$post = get_post( $object_id );
		if ( ! $post || ! self::has_hashtag( $post->post_content ) ) {
			return;
		}
		$time     = (int) get_post_time( 'U', true, $post );
		$match_id = self::match_at( $time );

		if ( ! $match_id ) {
			// Only a note posted now can start a match, never an imported old one.
			if ( abs( time() - $time ) > 6 * HOUR_IN_SECONDS ) {
				return;
			}
			$fixture = self::fixture_on( $time );
			if ( ! $fixture || $time < $fixture['kickoff'] - self::BEFORE || $time > $fixture['kickoff'] + self::AFTER ) {
				return;
			}
			$match_id = self::create( $fixture, (int) $post->post_author );
			if ( ! $match_id ) {
				return;
			}
		}

		$this->attach( $object_id, $match_id, $post->post_content, $time );
	}

	/** Link a take to its match, stamp the minute and apply any score it gives. */
	public function attach( int $take_id, int $match_id, string $content, int $time ): void {
		$kickoff = (int) get_post_meta( $match_id, 'nop_indieweb_match_kickoff', true );
		$minute  = Match_Clock::typed_minute( $content ) ?? Match_Clock::minute( $time - $kickoff );

		update_post_meta( $take_id, 'nop_indieweb_match_id', $match_id );
		update_post_meta( $take_id, 'nop_indieweb_match_minute', $minute );

		$score = Match_Clock::typed_score( $content );
		if ( null !== $score ) {
			update_post_meta( $match_id, 'nop_indieweb_match_score', $score );
		}
		self::sync( $match_id );
	}

	/**
	 * Bring the match post up to date from the API: score, half-time score, venue,
	 * whether it has finished, and the events. At most once a minute unless forced.
	 */
	public static function sync( int $match_id, bool $force = false ): void {
		$event_id = (int) get_post_meta( $match_id, 'nop_indieweb_match_fixture_id', true );
		$league   = (string) get_post_meta( $match_id, 'nop_indieweb_match_league', true );
		$lock     = 'nop_match_synced_' . $match_id;
		if ( ! $event_id || '' === $league || ( ! $force && get_transient( $lock ) ) ) {
			return;
		}
		set_transient( $lock, 1, MINUTE_IN_SECONDS );

		$summary = self::espn( $league . '/summary', [ 'event' => $event_id ] );
		$game    = $summary['header']['competitions'][0] ?? null;
		if ( ! is_array( $game ) ) {
			return;
		}
		$fixture = self::fixture_from_espn( $game, $league, (string) ( $summary['header']['league']['name'] ?? '' ) );
		if ( ! $fixture ) {
			return;
		}
		$events = Match_Events::from_espn( (array) ( $summary['keyEvents'] ?? [] ), $fixture['home_id'] );
		$venue  = (string) ( $summary['gameInfo']['venue']['fullName'] ?? $fixture['venue'] );
		$ht     = ( (int) ( $game['status']['period'] ?? 0 ) >= 2 || $fixture['finished'] ) ? Match_Events::half_time( $events ) : '';
		foreach ( [ 'score' => $fixture['score'], 'ht_score' => $ht, 'venue' => $venue, 'home_code' => $fixture['home_code'], 'away_code' => $fixture['away_code'], 'home_espn_short' => $fixture['home_short'], 'away_espn_short' => $fixture['away_short'], 'home_colours' => $fixture['home_colours'], 'away_colours' => $fixture['away_colours'] ] as $key => $value ) {
			if ( '' !== $value ) {
				update_post_meta( $match_id, 'nop_indieweb_match_' . $key, $value );
			}
		}
		if ( $fixture['finished'] ) {
			update_post_meta( $match_id, 'nop_indieweb_match_status', 'ft' );
		}
		update_post_meta( $match_id, 'nop_indieweb_match_events', $events );
		// The line-ups, once ESPN has them (about an hour before kick-off).
		$lineups = Match_Lineup::from_espn( (array) ( $summary['rosters'] ?? [] ) );
		if ( $lineups ) {
			update_post_meta( $match_id, 'nop_indieweb_match_lineups', $lineups );
		}
	}

	/**
	 * At full time: a last sync, mark the match finished, and post the closing
	 * take, which ends the social thread with the score and a link to the match page.
	 */
	public function full_time( int $match_id ): void {
		if ( self::KIND !== get_post_meta( $match_id, 'nop_indieweb_post_kind', true ) ) {
			return;
		}
		self::sync( $match_id, true );
		update_post_meta( $match_id, 'nop_indieweb_match_status', 'ft' );
		$kickoff = (int) get_post_meta( $match_id, 'nop_indieweb_match_kickoff', true );
		$score   = (string) get_post_meta( $match_id, 'nop_indieweb_match_score', true );

		// Once per match, and never for an old one (a test, or a late cron run).
		if ( get_post_meta( $match_id, 'nop_indieweb_match_ft_take', true ) || time() - $kickoff > DAY_IN_SECONDS ) {
			return;
		}
		$home = (string) get_post_meta( $match_id, 'nop_indieweb_match_home', true );
		$away = (string) get_post_meta( $match_id, 'nop_indieweb_match_away', true );
		$text = '' !== $score
			/* translators: The closing take. 1: home team, 2: score, e.g. 2–1, 3: away team, 4: link to the match page. */
			? sprintf( __( 'Full time: %1$s %2$s %3$s. Every take from the match: %4$s #UTB', 'nop-indieweb' ), $home, $score, $away, get_permalink( $match_id ) )
			/* translators: The closing take when the score isn't known. 1: home team, 2: away team, 3: link to the match page. */
			: sprintf( __( 'Full time: %1$s v %2$s. Every take from the match: %3$s #UTB', 'nop-indieweb' ), $home, $away, get_permalink( $match_id ) );

		$take = wp_insert_post( [
			'post_type'    => 'post',
			'post_status'  => 'publish',
			'post_author'  => (int) get_post_field( 'post_author', $match_id ),
			'post_content' => '<!-- wp:paragraph -->' . "\n" . '<p>' . esc_html( $text ) . '</p>' . "\n" . '<!-- /wp:paragraph -->',
			'meta_input'   => [
				'nop_indieweb_match_id'     => $match_id,
				'nop_indieweb_match_minute' => 'FT',
			],
		], true );
		if ( is_wp_error( $take ) ) {
			\NOP\IndieWeb\nop_indieweb_log( 'Match: could not post the full-time take', [ 'error' => $take->get_error_message() ] );
			return;
		}
		wp_set_object_terms( $take, 'note', Kind_Taxonomy::TAXONOMY );
		update_post_meta( $match_id, 'nop_indieweb_match_ft_take', $take );
	}

	/** The match post whose window covers a moment, or 0. */
	public static function match_at( int $time ): int {
		$ids = get_posts( [
			'post_type'      => 'post',
			'post_status'    => 'publish',
			'posts_per_page' => 1,
			'fields'         => 'ids',
			'no_found_rows'  => true,
			'tax_query'      => [ [ 'taxonomy' => Kind_Taxonomy::TAXONOMY, 'field' => 'slug', 'terms' => self::KIND ] ],
			'meta_query'     => [ [
				'key'     => 'nop_indieweb_match_kickoff',
				'value'   => [ $time - self::AFTER, $time + self::BEFORE ],
				'compare' => 'BETWEEN',
				'type'    => 'NUMERIC',
			] ],
		] );
		return $ids ? (int) $ids[0] : 0;
	}

	/**
	 * A match's takes, in the order they were posted (the full-time take last).
	 *
	 * @return int[]
	 */
	public static function takes( int $match_id ): array {
		return array_map( 'intval', get_posts( [
			'post_type'      => 'post',
			'post_status'    => 'publish',
			'posts_per_page' => 200,
			'fields'         => 'ids',
			'no_found_rows'  => true,
			'meta_query'     => [ [ 'key' => 'nop_indieweb_match_id', 'value' => $match_id, 'type' => 'NUMERIC' ] ],
			'orderby'        => [ 'date' => 'ASC', 'ID' => 'ASC' ],
		] ) );
	}

	/**
	 * The posts a take could reply to on social, nearest first: up to five
	 * earlier takes of its match, then the match post. Empty for a non-take.
	 *
	 * @return int[]
	 */
	public static function thread_before( int $post_id ): array {
		$match = (int) get_post_meta( $post_id, 'nop_indieweb_match_id', true );
		if ( ! $match ) {
			return [];
		}
		$ids = get_posts( [
			'post_type'      => 'post',
			'post_status'    => 'publish',
			'posts_per_page' => 5,
			'fields'         => 'ids',
			'no_found_rows'  => true,
			'post__not_in'   => [ $post_id ],
			'meta_query'     => [ [ 'key' => 'nop_indieweb_match_id', 'value' => $match, 'type' => 'NUMERIC' ] ],
			'date_query'     => [ [ 'column' => 'post_date_gmt', 'before' => get_post_field( 'post_date_gmt', $post_id ), 'inclusive' => true ] ],
			'orderby'        => [ 'date' => 'DESC', 'ID' => 'DESC' ],
		] );
		return array_merge( array_map( 'intval', $ids ), [ $match ] );
	}

	/** Create the match post for a fixture. Returns its ID, or 0. */
	public static function create( array $fixture, int $author = 0 ): int {
		$existing = self::match_at( $fixture['kickoff'] );
		if ( $existing ) {
			return $existing;
		}
		$date    = min( time(), $fixture['kickoff'] );
		$kickoff = wp_date( '00' === wp_date( 'i', $fixture['kickoff'] ) ? 'ga' : 'g.ia', $fixture['kickoff'] );
		/* translators: The match post, which opens the social thread. 1: home team, 2: away team, 3: competition, 4: kick-off time, e.g. 3pm. */
		$opener  = sprintf( __( '%1$s v %2$s, %3$s, kick-off %4$s. Thoughts as it happens in the replies. #UTB', 'nop-indieweb' ), $fixture['home'], $fixture['away'], $fixture['competition'], $kickoff );
		$id      = wp_insert_post( [
			'post_type'     => 'post',
			'post_status'   => 'publish',
			'post_author'   => $author ? $author : get_current_user_id(),
			/* translators: 1: home team, 2: away team. */
			'post_title'    => sprintf( __( '%1$s v %2$s', 'nop-indieweb' ), $fixture['home'], $fixture['away'] ),
			'post_content'  => '<!-- wp:paragraph -->' . "\n" . '<p>' . esc_html( $opener ) . '</p>' . "\n" . '<!-- /wp:paragraph -->',
			'post_date'     => get_date_from_gmt( gmdate( 'Y-m-d H:i:s', $date ) ),
			'post_date_gmt' => gmdate( 'Y-m-d H:i:s', $date ),
			'meta_input'    => [
				'nop_indieweb_match_home'        => $fixture['home'],
				'nop_indieweb_match_away'        => $fixture['away'],
				'nop_indieweb_match_kickoff'     => $fixture['kickoff'],
				'nop_indieweb_match_competition' => $fixture['competition'],
				'nop_indieweb_match_venue'       => $fixture['venue'],
				'nop_indieweb_match_fixture_id'  => $fixture['id'],
				'nop_indieweb_match_league'      => $fixture['league'],
				'nop_indieweb_match_home_code'   => $fixture['home_code'],
				'nop_indieweb_match_away_code'   => $fixture['away_code'],
				'nop_indieweb_match_home_espn_short' => $fixture['home_short'],
				'nop_indieweb_match_away_espn_short' => $fixture['away_short'],
				'nop_indieweb_match_home_colours' => $fixture['home_colours'],
				'nop_indieweb_match_away_colours' => $fixture['away_colours'],
				'nop_indieweb_match_status'      => 'live',
			],
		], true );
		if ( is_wp_error( $id ) ) {
			\NOP\IndieWeb\nop_indieweb_log( 'Match: could not create the match post', [ 'error' => $id->get_error_message() ] );
			return 0;
		}
		wp_set_object_terms( $id, self::KIND, Kind_Taxonomy::TAXONOMY );
		wp_schedule_single_event( $fixture['kickoff'] + 3 * HOUR_IN_SECONDS, self::FULL_TIME, [ $id ] );
		return $id;
	}

	/**
	 * The team's fixture on the (UK) day of a moment, from the scoreboard of each competition it might play in. Cached
	 * for half an hour, a day without one included, so a run of #UTB notes on a free day costs one look.
	 *
	 * @return array{id:int,league:string,home:string,away:string,home_id:string,home_code:string,away_code:string,home_short:string,away_short:string,home_colours:string,away_colours:string,kickoff:int,competition:string,venue:string,score:string,finished:bool}|null
	 */
	public static function fixture_on( int $time ): ?array {
		$day    = ( new \DateTimeImmutable( '@' . $time ) )->setTimezone( new \DateTimeZone( 'Europe/London' ) )->format( 'Ymd' );
		$key    = 'nop_match_fixture_' . $day;
		$cached = get_transient( $key );
		if ( is_array( $cached ) ) {
			return $cached ? $cached : null;
		}
		$team    = (string) apply_filters( 'nop_indieweb_match_team', 'Middlesbrough' );
		$fixture = null;
		$failed  = false;
		// The Championship first; the Premier League and the cups for a promotion or a cup run.
		foreach ( (array) apply_filters( 'nop_indieweb_match_leagues', [ 'eng.2', 'eng.1', 'eng.fa', 'eng.league_cup' ] ) as $league ) {
			$board = self::espn( $league . '/scoreboard', [ 'dates' => $day ] );
			if ( null === $board ) {
				$failed = true;
				continue;
			}
			foreach ( (array) ( $board['events'] ?? [] ) as $event ) {
				$game  = $event['competitions'][0] ?? null;
				$teams = is_array( $game ) ? array_map( static fn( $c ) => (string) ( $c['team']['displayName'] ?? '' ), (array) ( $game['competitors'] ?? [] ) ) : [];
				if ( in_array( $team, $teams, true ) ) {
					$fixture = self::fixture_from_espn( $game, (string) $league, (string) ( $board['leagues'][0]['name'] ?? '' ) );
					break 2;
				}
			}
		}
		if ( null === $fixture && $failed ) {
			return null; // A scoreboard failed: don't cache "no game", try again next time.
		}
		set_transient( $key, $fixture ?? [], 30 * MINUTE_IN_SECONDS );
		return $fixture;
	}

	/**
	 * One game from ESPN (a scoreboard event's or the summary header's competition), in our shape. Null without a
	 * kick-off or both teams.
	 *
	 * @param array<mixed> $game        The competition: id, date, competitors, status, venue.
	 * @param string       $league      ESPN's league slug, e.g. eng.2, which the summary needs.
	 * @param string       $competition The league's name.
	 * @return array{id:int,league:string,home:string,away:string,home_id:string,home_code:string,away_code:string,home_short:string,away_short:string,home_colours:string,away_colours:string,kickoff:int,competition:string,venue:string,score:string,finished:bool}|null
	 */
	private static function fixture_from_espn( array $game, string $league, string $competition ): ?array {
		$kickoff = strtotime( (string) ( $game['date'] ?? '' ) );
		$sides   = [];
		foreach ( (array) ( $game['competitors'] ?? [] ) as $c ) {
			if ( is_array( $c ) && in_array( $c['homeAway'] ?? '', [ 'home', 'away' ], true ) ) {
				$sides[ $c['homeAway'] ] = $c;
			}
		}
		if ( ! $kickoff || ! isset( $sides['home'], $sides['away'] ) ) {
			return null;
		}
		$started = 'pre' !== ( $game['status']['type']['state'] ?? 'pre' );
		return [
			'id'          => (int) ( $game['id'] ?? 0 ),
			'league'      => $league,
			'home'        => (string) ( $sides['home']['team']['displayName'] ?? '' ),
			'away'        => (string) ( $sides['away']['team']['displayName'] ?? '' ),
			'home_id'     => (string) ( $sides['home']['id'] ?? '' ),
			'home_code'   => (string) ( $sides['home']['team']['abbreviation'] ?? '' ),
			'away_code'   => (string) ( $sides['away']['team']['abbreviation'] ?? '' ),
			'home_short'  => (string) ( $sides['home']['team']['shortDisplayName'] ?? '' ),
			'away_short'  => (string) ( $sides['away']['team']['shortDisplayName'] ?? '' ),
			'home_colours' => self::colours( $sides['home']['team'] ?? [] ),
			'away_colours' => self::colours( $sides['away']['team'] ?? [] ),
			'kickoff'     => $kickoff,
			'competition' => $competition,
			'venue'       => (string) ( $game['venue']['fullName'] ?? '' ),
			'score'       => $started ? (int) ( $sides['home']['score'] ?? 0 ) . '–' . (int) ( $sides['away']['score'] ?? 0 ) : '',
			'finished'    => ! empty( $game['status']['type']['completed'] ),
		];
	}

	/**
	 * A club's colours from ESPN's team record: its main and second colour as "#rrggbb #rrggbb" (either may be missing;
	 * empty without both). The club's colours, not necessarily the kit worn.
	 *
	 * @param mixed $team ESPN's team record.
	 */
	private static function colours( $team ): string {
		$out = [];
		foreach ( [ 'color', 'alternateColor' ] as $key ) {
			$hex = is_array( $team ) ? strtolower( (string) ( $team[ $key ] ?? '' ) ) : '';
			if ( preg_match( '/^[0-9a-f]{6}$/', $hex ) ) {
				$out[] = '#' . $hex;
			}
		}
		return implode( ' ', $out );
	}

	/**
	 * One request to ESPN's soccer feed. The decoded answer, or null on any failure (logged).
	 *
	 * @param array<string,int|string> $params Query parameters.
	 * @return array<mixed>|null
	 */
	public static function espn( string $path, array $params ): ?array {
		$response = wp_safe_remote_get( 'https://site.api.espn.com/apis/site/v2/sports/soccer/' . $path . '?' . http_build_query( $params ), [
			'timeout'             => 10,
			'limit_response_size' => 4 * MB_IN_BYTES,
			// The feed refuses WordPress's own user agent ("WordPress/7.2; …", 403), so the plugin names itself.
			'user-agent'          => 'nop-indieweb/' . NOP_INDIEWEB_VERSION,
		] );
		if ( is_wp_error( $response ) || 200 !== wp_remote_retrieve_response_code( $response ) ) {
			\NOP\IndieWeb\nop_indieweb_log( 'Match: ESPN request failed', [ 'path' => $path, 'error' => is_wp_error( $response ) ? $response->get_error_message() : wp_remote_retrieve_response_code( $response ) ] );
			return null;
		}
		$body = json_decode( wp_remote_retrieve_body( $response ), true );
		if ( ! is_array( $body ) ) {
			\NOP\IndieWeb\nop_indieweb_log( 'Match: ESPN answer unreadable', [ 'path' => $path ] );
			return null;
		}
		return $body;
	}

	/**
	 * Notes posted around a match that aren't takes yet (posted before the match post existed, or before match posts
	 * existed at all): published notes with the match hashtag (or, with $any, every note) from an hour before kick-off
	 * to 150 minutes after it, oldest first. With $apply each becomes a take, stamped with the minute it was posted.
	 *
	 * @return array<int,array{id:int,minute:string,text:string}>
	 */
	public static function gather( int $match_id, bool $apply = false, bool $any = false ): array {
		$kickoff = (int) get_post_meta( $match_id, 'nop_indieweb_match_kickoff', true );
		if ( ! $kickoff || self::KIND !== get_post_meta( $match_id, 'nop_indieweb_post_kind', true ) ) {
			return [];
		}
		$ids   = get_posts( [
			'post_type'      => 'post',
			'post_status'    => 'publish',
			'posts_per_page' => 200,
			'fields'         => 'ids',
			'no_found_rows'  => true,
			'orderby'        => [ 'date' => 'ASC', 'ID' => 'ASC' ],
			'tax_query'      => [ [ 'taxonomy' => Kind_Taxonomy::TAXONOMY, 'field' => 'slug', 'terms' => 'note' ] ],
			'date_query'     => [ [
				'column'    => 'post_date_gmt',
				'after'     => gmdate( 'Y-m-d H:i:s', $kickoff - self::BEFORE ),
				'before'    => gmdate( 'Y-m-d H:i:s', $kickoff + self::AFTER ),
				'inclusive' => true,
			] ],
			'meta_query'     => [ [ 'key' => 'nop_indieweb_match_id', 'compare' => 'NOT EXISTS' ] ],
		] );
		$found = [];
		foreach ( $ids as $id ) {
			$post = get_post( (int) $id );
			if ( ! $post || ( ! $any && ! self::has_hashtag( $post->post_content ) ) ) {
				continue;
			}
			$time    = (int) get_post_time( 'U', true, $post );
			$found[] = [
				'id'     => (int) $id,
				'minute' => Match_Clock::typed_minute( $post->post_content ) ?? Match_Clock::minute( $time - $kickoff ),
				'text'   => wp_html_excerpt( wp_strip_all_tags( $post->post_content ), 60, '…' ),
			];
			if ( $apply ) {
				( new self() )->attach( (int) $id, $match_id, $post->post_content, $time );
			}
		}
		return $found;
	}

	private static function has_hashtag( string $content ): bool {
		$tag = strtolower( (string) apply_filters( 'nop_indieweb_match_hashtag', 'UTB' ) );
		return in_array( $tag, array_map( 'strtolower', Hashtags::extract( $content ) ), true );
	}
}
