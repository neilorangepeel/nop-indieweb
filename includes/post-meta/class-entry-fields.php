<?php
/**
 * Entry fields — the ready-to-read facts a theme binds to.
 *
 * Every value here is text a reader sees (formatted with the site's date and
 * locale settings, words translatable), served through the
 * `nop-indieweb/post-meta` Block Bindings source, so any block theme can lay a
 * kind out with core blocks: a Paragraph bound to `{"field":"visit_label"}`,
 * a Button bound to `source_url` / `source_label`, and so on. Empty string means
 * "nothing to show", so a theme can hide the block with :empty.
 *
 * The theme decides how things look; this decides what they say.
 */
declare( strict_types=1 );

namespace NOP\IndieWeb\Post_Meta;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class Entry_Fields {

	/** Field names this class answers (anything else falls through to the source's other fields). */
	public const FIELDS = [
		'subtitle', 'detail', 'display_title', 'post_number', 'permalink', 'day', 'date_time',
		'source_url', 'source_label',
		'cite_title', 'cite_excerpt', 'cite_image', 'cite_author', 'cite_site', 'cite_byline',
		'venue_category', 'visit_label', 'weather_label', 'country_short', 'city_line',
		'exercise_summary',
		'watch_released', 'watch_date', 'watch_director', 'watch_genres', 'watch_runtime', 'watch_country',
		'listen_artist_year',
		'rsvp_answer', 'rsvp_event', 'rsvp_when', 'rsvp_time', 'rsvp_where', 'rsvp_image',
		'quote_text', 'quote_body', 'quote_author', 'quote_work',
		'reply_count', 'reply_count_label', 'replies_label', 'repost_count',
		'camera_line', 'camera_name',
		'camera_type', 'camera_format', 'camera_mount', 'camera_year', 'camera_owned', 'camera_image_credit', 'camera_photos_label', 'camera_photos_url',
		'match_score_line', 'match_result', 'match_kickoff', 'match_competition', 'match_takes',
		'match_home_short', 'match_away_short', 'match_home_goals', 'match_away_goals', 'match_kicker', 'match_status_line', 'match_ht', 'match_venue', 'match_dateline', 'match_scorers_home', 'match_scorers_away', 'match_scorers_home_list', 'match_scorers_away_list',
		'match_home_code', 'match_away_code', 'match_scoreline', 'match_score_mid', 'match_ground_url', 'match_ground_credit',
	];

	/** @var array<int,array<string,string>> Values per post, worked out once a request. */
	private static array $cache = [];

	/**
	 * One field for one post, or null when the field isn't one of ours.
	 */
	public static function value( string $field, int $post_id ): ?string {
		if ( ! in_array( $field, self::FIELDS, true ) ) {
			return null;
		}
		if ( 'reply_count_label' === $field ) {
			return self::reply_count_label( $post_id );
		}
		if ( 'reply_count' === $field ) {
			return (string) self::reply_count( $post_id );
		}
		// Reposts (boosts, shares elsewhere) as a bare number; '' with none, so a block bound to it takes no room.
		if ( 'repost_count' === $field ) {
			$reposts = \NOP\IndieWeb\Webmention\Engagement_Counts::get( $post_id )['reposts'];
			return $reposts ? (string) $reposts : '';
		}
		// The same count, always worded: a reply count shown on its own (a spec row, a list) says so when there are none.
		if ( 'replies_label' === $field ) {
			return self::reply_count_label( $post_id ) ?: __( 'No replies', 'nop-indieweb' );
		}
		self::$cache[ $post_id ] ??= self::compute( $post_id );
		return self::$cache[ $post_id ][ $field ] ?? '';
	}

	/** US state names to their postal codes, for a city line. */
	private const US_STATES = [
		'alabama' => 'AL', 'alaska' => 'AK', 'arizona' => 'AZ', 'arkansas' => 'AR', 'california' => 'CA', 'colorado' => 'CO',
		'connecticut' => 'CT', 'delaware' => 'DE', 'district of columbia' => 'DC', 'florida' => 'FL', 'georgia' => 'GA',
		'hawaii' => 'HI', 'idaho' => 'ID', 'illinois' => 'IL', 'indiana' => 'IN', 'iowa' => 'IA', 'kansas' => 'KS',
		'kentucky' => 'KY', 'louisiana' => 'LA', 'maine' => 'ME', 'maryland' => 'MD', 'massachusetts' => 'MA',
		'michigan' => 'MI', 'minnesota' => 'MN', 'mississippi' => 'MS', 'missouri' => 'MO', 'montana' => 'MT',
		'nebraska' => 'NE', 'nevada' => 'NV', 'new hampshire' => 'NH', 'new jersey' => 'NJ', 'new mexico' => 'NM',
		'new york' => 'NY', 'north carolina' => 'NC', 'north dakota' => 'ND', 'ohio' => 'OH', 'oklahoma' => 'OK',
		'oregon' => 'OR', 'pennsylvania' => 'PA', 'rhode island' => 'RI', 'south carolina' => 'SC', 'south dakota' => 'SD',
		'tennessee' => 'TN', 'texas' => 'TX', 'utah' => 'UT', 'vermont' => 'VT', 'virginia' => 'VA', 'washington' => 'WA',
		'west virginia' => 'WV', 'wisconsin' => 'WI', 'wyoming' => 'WY',
	];

	/** A country's short form: a stored code as it is, else its ISO code from ICU's English names ("Ireland" → IE); the UK as "UK"; the name itself without intl or a match. */
	private static function country_code( string $country ): string {
		if ( 2 === strlen( $country ) && ctype_alpha( $country ) ) {
			$code = strtoupper( $country );
			return 'GB' === $code ? 'UK' : $code;
		}
		if ( '' === $country || ! class_exists( 'ResourceBundle' ) ) {
			return $country;
		}
		$names = \ResourceBundle::create( 'en', 'ICUDATA-region' );
		foreach ( $names ? $names['Countries'] : [] as $code => $name ) {
			if ( 2 === strlen( (string) $code ) && 0 === strcasecmp( (string) $name, $country ) ) {
				return 'GB' === $code ? 'UK' : (string) $code;
			}
		}
		return $country;
	}

	private static function meta( int $post_id, string $key ): string {
		return (string) get_post_meta( $post_id, 'nop_indieweb_' . $key, true );
	}

	/** "Owned", "Owned ×2 · since Jul 2025", "Had · 2005–2012": a collection item's status, count and dates. */
	private static function collection_owned( int $post_id ): string {
		$month = static function ( string $value ): string {
			$date = preg_match( '/^\d{4}-\d{2}/', $value ) ? date_create_immutable( substr( $value, 0, 7 ) . '-01' ) : false;
			return $date ? (string) wp_date( 'M Y', $date->getTimestamp() ) : $value;
		};
		$had      = 'had' === self::meta( $post_id, 'collection_status' );
		$count    = (int) self::meta( $post_id, 'collection_count' );
		$acquired = $month( self::meta( $post_id, 'collection_acquired' ) );
		$parted   = $month( self::meta( $post_id, 'collection_parted' ) );
		$line     = $had ? __( 'Had', 'nop-indieweb' ) : __( 'Owned', 'nop-indieweb' );
		$line    .= $count > 1 ? ' ×' . $count : '';
		if ( $had && ( $acquired || $parted ) ) {
			$line .= ' · ' . trim( $acquired . '–' . $parted, '–' );
		} elseif ( $acquired ) {
			/* translators: %s: month and year acquired, e.g. Jul 2025. */
			$line .= ' · ' . sprintf( __( 'since %s', 'nop-indieweb' ), $acquired );
		}
		return $line;
	}

	/** An event's date as a timestamp, read in the site's timezone unless it carries its own offset; 0 when unreadable. */
	private static function event_time( string $value ): int {
		$date = '' !== $value ? date_create_immutable( $value, wp_timezone() ) : false;
		return $date ? $date->getTimestamp() : 0;
	}

	/** The RSVP's answer, with a Yes to an event that has started read as 'went'. */
	public static function rsvp_state( int $post_id ): string {
		$answer = self::meta( $post_id, 'rsvp' );
		$start  = self::meta( $post_id, 'rsvp_event_start' );
		if ( 'yes' === $answer && $start ) {
			$at = self::event_time( str_contains( $start, ':' ) ? $start : $start . ' 23:59' );
			if ( $at && $at < time() ) {
				return 'went';
			}
		}
		return $answer;
	}

	private static function kind( int $post_id ): string {
		$terms = get_the_terms( $post_id, \NOP\IndieWeb\Kind\Kind_Taxonomy::TAXONOMY );
		return $terms && ! is_wp_error( $terms ) ? (string) $terms[0]->slug : '';
	}


	/** "5km Run", "25km Cycle", "800m Walk", "45min Yoga", or the activity alone. */
	public static function exercise_summary( int $post_id ): string {
		$type = self::meta( $post_id, 'exercise_type' );
		if ( '' === $type ) {
			return '';
		}
		$names = [
			'run'      => __( 'Run', 'nop-indieweb' ),
			'ride'     => __( 'Cycle', 'nop-indieweb' ),
			'walk'     => __( 'Walk', 'nop-indieweb' ),
			'hike'     => __( 'Hike', 'nop-indieweb' ),
			'swim'     => __( 'Swim', 'nop-indieweb' ),
			'rowing'   => __( 'Row', 'nop-indieweb' ),
			'strength' => __( 'Strength', 'nop-indieweb' ),
			'yoga'     => __( 'Yoga', 'nop-indieweb' ),
			'workout'  => __( 'Workout', 'nop-indieweb' ),
		];
		$name    = $names[ $type ] ?? ucfirst( str_replace( [ '-', '_' ], ' ', $type ) );
		$metres  = (float) self::meta( $post_id, 'exercise_distance_m' );
		$seconds = (int) self::meta( $post_id, 'exercise_duration_s' );
		if ( $metres >= 1000 ) {
			// One decimal, and none at all on a round number: 5km, not 5.0km.
			$amount = rtrim( rtrim( number_format( $metres / 1000, 1, '.', '' ), '0' ), '.' ) . 'km';
		} elseif ( $metres > 0 ) {
			$amount = (int) round( $metres ) . 'm';
		} elseif ( $seconds > 0 ) {
			$amount = max( 1, (int) round( $seconds / 60 ) ) . 'min';
		} else {
			return $name;
		}
		return $amount . ' ' . $name;
	}

	/** Replies as the Replies block lists them: webmention replies and comments together, threads included. */
	private static function reply_count( int $post_id ): int {
		if ( ! function_exists( 'nop_wm_get_data' ) ) {
			require_once NOP_INDIEWEB_DIR . 'includes/webmention-render.php';
		}
		$data  = nop_wm_get_data( $post_id );
		$count = count( $data['replies'] );
		foreach ( $data['children'] as $children ) {
			$count += count( (array) $children );
		}
		return $count;
	}

	private static function reply_count_label( int $post_id ): string {
		$count = self::reply_count( $post_id );
		/* translators: %d: number of replies */
		return $count ? sprintf( _n( '%d reply', '%d replies', $count, 'nop-indieweb' ), $count ) : '';
	}

	/**
	 * @return array<string,string>
	 */
	private static function compute( int $post_id ): array {
		$kind = self::kind( $post_id );
		$f    = [];

		$f['post_number'] = '#' . $post_id;
		// The entry's own page, for a button (core's post-data source needs the post in the block's context, which a Button has not).
		$f['permalink']   = (string) get_permalink( $post_id );
		$f['day']         = (string) get_the_date( 'j M Y', $post_id );
		$f['date_time']   = $f['day'] . ' · ' . get_the_date( 'H:i', $post_id );
		$f['camera_name'] = self::camera_name( $post_id );

		if ( '' !== self::meta( $post_id, 'weather_temp_c' ) ) {
			$summary            = self::meta( $post_id, 'weather_summary' );
			$f['weather_label'] = round( (float) self::meta( $post_id, 'weather_temp_c' ) ) . '°C' . ( $summary ? ' · ' . $summary : '' );
		}

		$title = html_entity_decode( (string) get_the_title( $post_id ), ENT_QUOTES );

		switch ( $kind ) {
			case 'checkin':
				$f['subtitle']     = self::meta( $post_id, 'venue_address' );
				$f['country_short']  = self::country_code( self::meta( $post_id, 'venue_country' ) );
				// "Belfast, UK", "Colorado Springs, CO": the city and, in the US, its state, elsewhere the country.
				$short          = $f['country_short'];
				$region         = self::meta( $post_id, 'venue_region' );
				$suffix         = 'US' === $short ? ( self::US_STATES[ strtolower( $region ) ] ?? ( 2 === strlen( $region ) ? strtoupper( $region ) : 'US' ) ) : $short;
				$f['city_line'] = implode( ', ', array_filter( [ self::meta( $post_id, 'venue_locality' ), $suffix ] ) );
				$f['source_url']   = self::meta( $post_id, 'checkin_url' ) ?: self::meta( $post_id, 'source_url' );
				$f['source_label'] = $f['source_url'] ? 'Swarm' : '';
				$visit             = (int) self::meta( $post_id, 'venue_visit_number' );
				if ( $visit ) {
					/* translators: %s: ordinal, e.g. 258th */
					$f['visit_label'] = $visit < 2 ? __( 'First visit', 'nop-indieweb' ) : sprintf( __( '%s visit', 'nop-indieweb' ), \NOP\IndieWeb\nop_indieweb_ordinal( $visit ) );
				}
				$categories = get_post_meta( $post_id, 'nop_indieweb_venue_categories', true );
				if ( is_array( $categories ) && $categories ) {
					$first               = reset( $categories );
					$f['venue_category'] = is_array( $first ) ? (string) ( $first['name'] ?? '' ) : (string) $first;
				}
				$venue = self::meta( $post_id, 'venue_name' );
				if ( ! $venue ) {
					$town  = self::meta( $post_id, 'venue_locality' ) ?: self::meta( $post_id, 'venue_region' );
					$venue = $town ? (string) preg_replace( '/, ' . preg_quote( $town, '/' ) . '$/', '', $title ) : '';
				}
				$f['display_title'] = $venue ?: $title;
				$f['detail']        = $f['visit_label'] ?? '';
				break;

			case 'match':
				$home    = self::meta( $post_id, 'match_home' );
				$away    = self::meta( $post_id, 'match_away' );
				$score   = self::meta( $post_id, 'match_score' );
				$kickoff = (int) self::meta( $post_id, 'match_kickoff' );
				// "Watford 1–2 Middlesbrough", or "Watford v Middlesbrough" before a score is known.
				$f['match_score_line']  = '' !== $score ? "{$home} {$score} {$away}" : "{$home} v {$away}";
				$f['match_result']      = 'ft' === self::meta( $post_id, 'match_status' ) ? __( 'Full time', 'nop-indieweb' ) : __( 'Live', 'nop-indieweb' );
				$f['match_kickoff']     = $kickoff ? (string) wp_date( 'j M Y · H:i', $kickoff ) : '';
				$f['match_competition'] = self::meta( $post_id, 'match_competition' );
				$takes                  = count( \NOP\IndieWeb\Football\Match_Day::takes( $post_id ) );
				/* translators: %d: number of takes posted during the match */
				$f['match_takes']       = $takes ? sprintf( _n( '%d take', '%d takes', $takes, 'nop-indieweb' ), $takes ) : '';
				// The scorecard: each side's short name and goals, '' for the goals before a score is known. The name: one set
				// on the match wins, else the list (Neil's own: Boro, Forest), else ESPN's short name (Preston, Accrington),
				// else the rule in Match_Clock::short_name().
				$short                  = (array) apply_filters( 'nop_indieweb_match_short_names', \NOP\IndieWeb\Football\Match_Clock::SHORT_NAMES );
				$goals                  = '' !== $score ? explode( '–', $score ) : [];
				$name_short             = fn( string $name, string $side ) => (string) ( self::meta( $post_id, 'match_' . $side . '_short' ) ?: ( $short[ $name ] ?? ( self::meta( $post_id, 'match_' . $side . '_espn_short' ) ?: \NOP\IndieWeb\Football\Match_Clock::short_name( $name, $short ) ) ) );
				$f['match_home_short']  = $name_short( $home, 'home' );
				$f['match_away_short']  = $name_short( $away, 'away' );
				// The one-line scoreboard, as a results ticker sets it: "PNE 1–3 BORO" (or "PNE v BORO" before a score).
				// Each side's code: the list (filter `nop_indieweb_match_codes`; Boro is BORO, not ESPN's MID) wins,
				// then ESPN's three letters stored on the match, then the short name's first three.
				$codes                  = (array) apply_filters( 'nop_indieweb_match_codes', [ 'Middlesbrough' => 'BORO' ] );
				$code                   = fn( string $name, string $side ) => (string) ( $codes[ $name ] ?? ( self::meta( $post_id, 'match_' . $side . '_code' ) ?: mb_strtoupper( mb_substr( (string) $f[ 'match_' . $side . '_short' ], 0, 3 ) ) ) );
				$f['match_home_code']   = $code( $home, 'home' );
				$f['match_away_code']   = $code( $away, 'away' );
				$f['match_score_mid']   = '' !== $score ? $score : 'v';
				$f['match_scoreline']   = '' !== $score ? "{$f['match_home_code']} {$score} {$f['match_away_code']}" : "{$f['match_home_code']} v {$f['match_away_code']}";
				$f['match_home_goals']  = 2 === count( $goals ) ? $goals[0] : '';
				$f['match_away_goals']  = 2 === count( $goals ) ? $goals[1] : '';
				$ht                    = self::meta( $post_id, 'match_ht_score' );
				/* translators: %s: half-time score, e.g. 0–1 */
				$f['match_ht']          = '' !== $ht ? sprintf( __( 'HT %s', 'nop-indieweb' ), $ht ) : '';
				$f['match_venue']       = self::meta( $post_id, 'match_venue' );
				// A picture of the ground: the attachment whose nop_indieweb_ground meta is this venue (ESPN's name), its
				// caption the credit ("Photo: domfell, CC BY 2.0").
				$ground                    = '' !== $f['match_venue'] ? get_posts( [ 'post_type' => 'attachment', 'post_status' => 'inherit', 'numberposts' => 1, 'fields' => 'ids', 'meta_key' => 'nop_indieweb_ground', 'meta_value' => $f['match_venue'], 'no_found_rows' => true ] ) : []; // phpcs:ignore WordPress.DB.SlowDBQuery -- one indexed key, single row.
				$f['match_ground_url']     = $ground ? (string) wp_get_attachment_image_url( (int) $ground[0], 'full' ) : '';
				$f['match_ground_credit']  = $ground ? (string) wp_get_attachment_caption( (int) $ground[0] ) : '';
				// The scoreboard's kicker: the competition alone, by its proper name: ESPN's "English League Championship",
				// "English League One" read as the EFL's own ("EFL Championship", "EFL League One"), and "English" off the
				// rest ("FA Cup", "Carabao Cup"); where and when are the dateline's (match_dateline).
				$f['match_kicker']      = (string) preg_replace(
					[ '/^English League Championship$/', '/^English (League (?:One|Two))$/', '/^English /' ],
					[ 'EFL Championship', 'EFL $1', '' ],
					self::meta( $post_id, 'match_competition' )
				);
				// A newspaper report's dateline: "Deepdale · Sat 12 Dec · KO 12:30".
				$f['match_dateline']    = implode( ' · ', array_filter( [
					self::meta( $post_id, 'match_venue' ),
					$kickoff ? (string) wp_date( 'D j M', $kickoff ) : '',
					/* translators: %s: kick-off time, e.g. 15:00 */
					$kickoff ? sprintf( __( 'KO %s', 'nop-indieweb' ), wp_date( 'H:i', $kickoff ) ) : '',
				] ) );
				// The foot carries the facts too: "Full time · Half-time 0–1 · Racecourse Ground · KO 19:45".
				$f['match_status_line'] = implode( ' · ', array_filter( [
					$f['match_result'],
					/* translators: %s: half-time score, e.g. 0–1 */
					'' !== $ht ? sprintf( __( 'Half-time %s', 'nop-indieweb' ), $ht ) : '',
					$f['match_venue'],
					/* translators: %s: kick-off time, e.g. 19:45 */
					$kickoff ? sprintf( __( 'KO %s', 'nop-indieweb' ), wp_date( 'H:i', $kickoff ) ) : '',
				] ) );
				$events                 = get_post_meta( $post_id, 'nop_indieweb_match_events', true );
				$scorers                = \NOP\IndieWeb\Football\Match_Events::scorers( is_array( $events ) ? $events : [] );
				$f['match_scorers_home'] = $scorers['home'];
				$f['match_scorers_away'] = $scorers['away'];
				// The same, one scorer a line under each side's code: "T. Small (59′)" (newlines; the theme sets pre-line).
				$listed                       = \NOP\IndieWeb\Football\Match_Events::scorers( is_array( $events ) ? $events : [], true );
				$f['match_scorers_home_list'] = $listed['home'];
				$f['match_scorers_away_list'] = $listed['away'];
				$f['subtitle']          = $f['match_competition'];
				$f['detail']            = implode( ' · ', array_filter( [ $score, $f['match_result'] ] ) );
				break;

			case 'exercise':
				$f['exercise_summary'] = self::exercise_summary( $post_id );
				$f['subtitle']         = (string) preg_replace( '/^[\d.]+k?m(in)? /', '', $f['exercise_summary'] );
				$f['source_url']       = self::meta( $post_id, 'exercise_source_url' );
				$f['source_label']     = $f['source_url'] ? ucfirst( self::meta( $post_id, 'service' ) ?: 'Strava' ) : '';
				$f['detail']           = $f['exercise_summary'];
				break;

			case 'watch':
				$f['subtitle']       = self::meta( $post_id, 'film_rewatch' ) ? __( 'Rewatch', 'nop-indieweb' ) : '';
				$f['watch_released'] = self::meta( $post_id, 'film_year' );
				$watched             = self::meta( $post_id, 'watch_date' );
				$f['watch_date']     = $watched ? (string) wp_date( 'j M Y', (int) strtotime( $watched ) ) : '';
				$f['watch_director'] = self::meta( $post_id, 'film_director' );
				$f['watch_genres']   = self::meta( $post_id, 'film_genres' );
				$minutes             = (int) self::meta( $post_id, 'film_runtime' );
				// "1h 16m", "52m".
				$f['watch_runtime']  = $minutes ? ltrim( ( intdiv( $minutes, 60 ) ? intdiv( $minutes, 60 ) . 'h ' : '' ) . ( $minutes % 60 ? ( $minutes % 60 ) . 'm' : '' ) ) : '';
				$f['watch_country']  = self::meta( $post_id, 'film_country' );
				$f['source_url']     = self::meta( $post_id, 'source_url' );
				$f['source_label']   = $f['source_url'] ? 'Letterboxd' : '';
				break;

			case 'camera':
				$f['camera_type']   = self::meta( $post_id, 'camera_type' );
				$f['camera_format'] = self::meta( $post_id, 'camera_format' );
				$f['camera_mount']  = self::meta( $post_id, 'camera_mount' );
				$f['camera_year']   = self::meta( $post_id, 'camera_year' );
				$f['camera_owned']  = self::collection_owned( $post_id );
				// The cover's credit (a placeholder's source and licence), from its caption.
				$cover                     = (int) get_post_thumbnail_id( $post_id );
				$f['camera_image_credit']  = $cover ? wp_kses( (string) wp_get_attachment_caption( $cover ), [ 'a' => [ 'href' => [] ] ] ) : '';
				$term                      = get_term_by( 'slug', (string) get_post_field( 'post_name', $post_id ), \NOP\IndieWeb\Kind\Camera_Taxonomy::TAXONOMY );
				$count                     = $term instanceof \WP_Term ? (int) $term->count : 0;
				/* translators: %d: number of posts with photos taken with this camera. */
				$f['camera_photos_label']  = $count ? sprintf( _n( '%d post taken with it', 'All %d posts taken with it', $count, 'nop-indieweb' ), $count ) : '';
				$f['camera_photos_url']    = $count ? (string) get_term_link( $term ) : '';
				break;

			case 'listen':
				// The post opens "Artist, Year." ("The Strokes, 2011.").
				$first = wp_strip_all_tags( (string) ( parse_blocks( (string) get_post_field( 'post_content', $post_id ) )[0]['innerHTML'] ?? '' ) );
				if ( preg_match( '/^\s*([^,.\n]{1,60}),\s*((?:19|20)\d{2})\.?\s*$/u', $first, $m ) ) {
					$f['listen_artist_year'] = $m[1] . ' · ' . $m[2];
				}
				$f['detail'] = $f['listen_artist_year'] ?? '';
				break;

			case 'rsvp':
				$answers           = [
					'yes'        => __( 'Going', 'nop-indieweb' ),
					'went'       => __( 'Went', 'nop-indieweb' ),
					'maybe'      => __( 'Maybe', 'nop-indieweb' ),
					'no'         => __( 'Not going', 'nop-indieweb' ),
					'interested' => __( 'Interested', 'nop-indieweb' ),
				];
				$f['rsvp_answer']  = $answers[ self::rsvp_state( $post_id ) ] ?? '';
				$f['subtitle']     = $f['rsvp_answer'];
				$f['detail']       = $f['rsvp_answer'];
				$f['source_url']   = self::meta( $post_id, 'in_reply_to' );
				$f['source_label'] = $f['source_url'] ? (string) wp_parse_url( $f['source_url'], PHP_URL_HOST ) : '';
				// The event, as its tile names it: its own name, else the title without the answer in front.
				$f['rsvp_event']    = self::meta( $post_id, 'rsvp_event_name' ) ?: trim( str_contains( $title, '·' ) ? substr( $title, strpos( $title, '·' ) + 2 ) : $title );
				$f['display_title'] = $f['rsvp_event'];
				$start_raw          = self::meta( $post_id, 'rsvp_event_start' );
				$start              = self::event_time( $start_raw );
				$end                = self::event_time( self::meta( $post_id, 'rsvp_event_end' ) );
				if ( $start ) {
					$multi_day      = $end && wp_date( 'Y-m-d', $end ) !== wp_date( 'Y-m-d', $start );
					$has_time       = str_contains( $start_raw, ':' );
					$f['rsvp_time'] = $has_time ? (string) wp_date( 'H:i', $start ) : '';
					$f['rsvp_when'] = wp_date( 'j M Y', $start ) . ( $multi_day ? ' – ' . wp_date( 'j M', $end ) : ( $has_time ? ' · ' . $f['rsvp_time'] : '' ) );
				}
				$f['rsvp_where'] = self::meta( $post_id, 'rsvp_event_location' );
				// The event's own photo, as parsed from its page (a remote URL, not an attachment).
				$f['rsvp_image'] = self::meta( $post_id, 'rsvp_event_image' );
				break;

			case 'story':
				// A story posted elsewhere first (Bluesky, Instagram): its source, named as the reader knows it.
				$f['source_url']   = self::meta( $post_id, 'source_url' );
				$host              = $f['source_url'] ? (string) preg_replace( '/^www\./', '', (string) wp_parse_url( $f['source_url'], PHP_URL_HOST ) ) : '';
				$f['source_label'] = [ 'bsky.app' => 'Bluesky', 'instagram.com' => 'Instagram' ][ $host ] ?? $host;
				break;

			case 'photo':
				$f['camera_line']  = self::camera_line( $post_id );
				$f['source_url']   = self::meta( $post_id, 'source_url' );
				$f['source_label'] = $f['source_url'] ? (string) preg_replace( '/^www\./', '', (string) wp_parse_url( $f['source_url'], PHP_URL_HOST ) ) : '';
				break;

			case 'bookmark':
			case 'like':
			case 'reply':
			case 'repost':
			case 'quote':
				$keys = [ 'bookmark' => 'bookmark_of', 'like' => 'like_of', 'reply' => 'in_reply_to', 'repost' => 'repost_of', 'quote' => 'quote_of' ];
				$url  = self::meta( $post_id, $keys[ $kind ] ) ?: (string) get_post_meta( $post_id, '_nop_indieweb_cite_source', true );
				$host = $url ? (string) preg_replace( '/^www\./', '', (string) wp_parse_url( $url, PHP_URL_HOST ) ) : '';
				$f['source_url']   = $url;
				$f['source_label'] = $host;
				if ( 'quote' === $kind ) {
					[ $f['quote_text'], $f['quote_author'], $f['quote_work'] ] = self::quote( $post_id );
					// The quotation without its marks, for a design that sets it apart some other way (size, a rule).
					$f['quote_body'] = (string) preg_replace( '/^\x{201C}|\x{201D}$/u', '', $f['quote_text'] );
					$f['detail'] = $f['quote_author'];
					break;
				}
				$cite = self::meta( $post_id, 'cite_title' );
				if ( ! $cite && $url && preg_match( '#/(@[\w.]+)#', (string) wp_parse_url( $url, PHP_URL_PATH ), $m ) ) {
					// A Mastodon-style post has no title of its own: name it by its author.
					/* translators: %s: an @handle */
					$cite = sprintf( __( 'A post by %s', 'nop-indieweb' ), $m[1] );
				}
				$f['cite_title']    = $cite ?: $host;
				$f['cite_excerpt']  = self::meta( $post_id, 'cite_excerpt' );
				$f['cite_image']    = self::meta( $post_id, 'cite_image' );
				$f['cite_author']   = self::meta( $post_id, 'cite_author_name' );
				$f['cite_site']     = self::meta( $post_id, 'cite_site_name' ) ?: $host;
				// "Cole Peters · adactio.com": who and where, for a link's preview.
				$f['cite_byline']   = implode( ' · ', array_filter( [ $f['cite_author'], $f['cite_site'] ] ) );
				// The kind label already says "Liked": the title is the thing itself.
				$f['display_title'] = $cite ?: (string) preg_replace( '/^[^·]{2,16}\s·\s/u', '', $title );
				$f['detail']        = $f['cite_site'];
				break;
		}

		// A note is untitled on purpose: name it by its opening words, never "(no title)".
		$f['display_title'] = ( $f['display_title'] ?? '' ) ?: ( '' !== trim( $title ) ? $title : wp_trim_words( wp_strip_all_tags( (string) get_post_field( 'post_content', $post_id ) ), 6, '…' ) );
		return $f;
	}

	/**
	 * The camera(s) a post was taken with, from the Camera taxonomy, each linked to its page
	 * ("<a href=…>Canon EOS R5</a>"); '' when none is tagged.
	 */
	private static function camera_name( int $post_id ): string {
		$terms = get_the_terms( $post_id, \NOP\IndieWeb\Kind\Camera_Taxonomy::TAXONOMY );
		if ( ! $terms || is_wp_error( $terms ) ) {
			return '';
		}
		$links = [];
		foreach ( $terms as $term ) {
			$camera  = get_page_by_path( $term->slug, OBJECT, 'post' );
			$url     = $camera instanceof \WP_Post ? (string) get_permalink( $camera ) : (string) get_term_link( $term );
			$links[] = '<a href="' . esc_url( $url ) . '">' . esc_html( $term->name ) . '</a>';
		}
		return implode( ', ', $links );
	}

	/**
	 * The first photo's camera and settings as one line ("<a>Canon EOS R5</a> · 23mm · f/2 · 1/250s · ISO 400"): the
	 * camera from the Camera taxonomy, linked to its page, or else the model WordPress read out of the file at upload,
	 * unlinked. '' when there is neither (an imported photo usually has none). HTML: every part is escaped.
	 */
	private static function camera_line( int $post_id ): string {
		$ids = array_filter( array_map( 'absint', (array) get_post_meta( $post_id, 'nop_indieweb_photo_ids', true ) ) );
		$id  = $ids ? (int) reset( $ids ) : (int) get_post_thumbnail_id( $post_id );
		$m   = $id ? ( wp_get_attachment_metadata( $id )['image_meta'] ?? [] ) : [];
		$shutter = (float) ( $m['shutter_speed'] ?? 0 );
		return implode(
			' · ',
			array_filter(
				[
					self::camera_name( $post_id ) ?: esc_html( trim( (string) ( $m['camera'] ?? '' ) ) ),
					(float) ( $m['focal_length'] ?? 0 ) ? round( (float) $m['focal_length'] ) . 'mm' : '',
					(float) ( $m['aperture'] ?? 0 ) ? 'f/' . round( (float) $m['aperture'], 1 ) : '',
					$shutter ? ( $shutter < 1 ? '1/' . round( 1 / $shutter ) : round( $shutter, 1 ) ) . 's' : '',
					(int) ( $m['iso'] ?? 0 ) ? 'ISO ' . (int) $m['iso'] : '',
				]
			)
		);
	}

	/**
	 * A quote post's own Quote block: [ "the quotation", author, the work and year ].
	 *
	 * @return array{0:string,1:string,2:string}
	 */
	private static function quote( int $post_id ): array {
		foreach ( parse_blocks( (string) get_post_field( 'post_content', $post_id ) ) as $block ) {
			if ( 'core/quote' !== $block['blockName'] ) {
				continue;
			}
			// The cite reads "Author, Work, Year": the author, then the rest (the work and its year).
			$author = '';
			$work   = '';
			if ( preg_match( '#<cite[^>]*>(.*?)</cite>#is', (string) $block['innerHTML'], $m ) ) {
				$parts  = array_map( 'trim', explode( ',', trim( wp_strip_all_tags( $m[1] ) ), 2 ) );
				$author = $parts[0];
				$work   = $parts[1] ?? '';
			}
			$text = '';
			foreach ( $block['innerBlocks'] as $inner ) {
				$text .= ' ' . wp_strip_all_tags( (string) $inner['innerHTML'] );
			}
			$text = trim( (string) preg_replace( '/\s+/', ' ', $text ) );
			return [ $text ? "\u{201C}" . $text . "\u{201D}" : '', $author, $work ];
		}
		return [ '', '', '' ];
	}
}
