<?php
declare( strict_types=1 );

namespace NOP\IndieWeb\Football;

// Prevent direct file access.
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Match events from ESPN's match summary (`keyEvents`), in the shape stored on a
 * match post, and what the page reads from them. No WordPress, so it is
 * unit-tested in tests/php/MatchEventsTest.php.
 *
 * A stored event: minute ("67", "90+3"), type (goal, penalty, own-goal,
 * missed-penalty, yellow, second-yellow, red, sub, var), side (home or away:
 * the team the event belongs to), player, assist (a sub's player coming on),
 * detail (the feed's own wording, e.g. "Goal - Header").
 */
class Match_Events {

	/**
	 * ESPN's key events (goals, cards, subs) in the stored shape, in minute order. Kick-off, half-time and delays are
	 * left out. A goal's participants are the scorer then the assist; a substitution's, the player coming on then the
	 * one going off (stored as player = off, assist = on, as the page reads them).
	 *
	 * @param array<mixed> $key_events The summary's `keyEvents` list.
	 * @param string       $home_id    The home team's ESPN id.
	 * @return array<int,array{minute:string,type:string,side:string,player:string,assist:string,detail:string}>
	 */
	public static function from_espn( array $key_events, string $home_id ): array {
		$events = [];
		foreach ( $key_events as $e ) {
			if ( ! is_array( $e ) ) {
				continue;
			}
			$detail = (string) ( $e['type']['text'] ?? '' );
			$type   = self::espn_type( (string) ( $e['type']['type'] ?? '' ), $detail );
			if ( '' === $type ) {
				continue;
			}
			$names = array_map( static fn( $p ) => (string) ( is_array( $p ) ? ( $p['athlete']['displayName'] ?? '' ) : '' ), (array) ( $e['participants'] ?? [] ) );
			[ $player, $assist ] = 'sub' === $type ? [ $names[1] ?? '', $names[0] ?? '' ] : [ $names[0] ?? '', $names[1] ?? '' ];
			$events[] = [
				// "45'+3'" → "45+3".
				'minute' => str_replace( "'", '', (string) ( $e['clock']['displayValue'] ?? '' ) ),
				'type'   => $type,
				'side'   => (string) ( $e['team']['id'] ?? '' ) === $home_id ? 'home' : 'away',
				'player' => $player,
				'assist' => 'goal' === $type || 'sub' === $type ? $assist : '',
				'detail' => $detail,
			];
		}
		usort( $events, fn( $a, $b ) => self::sort_key( $a['minute'] ) <=> self::sort_key( $b['minute'] ) );
		return $events;
	}

	/** ESPN's event type slug ("goal---header", "penalty---scored", "red-card"…) as a stored type, or '' to leave out. */
	private static function espn_type( string $slug, string $text ): string {
		$t = strtolower( $text );
		return match ( true ) {
			str_starts_with( $slug, 'own-goal' )                                          => 'own-goal',
			str_starts_with( $slug, 'penalty' ) && str_contains( $slug, 'scored' )        => 'penalty',
			str_starts_with( $slug, 'penalty' )                                           => 'missed-penalty',
			str_starts_with( $slug, 'goal' )                                              => 'goal',
			'yellow-card' === $slug && str_contains( $t, 'second' )                      => 'second-yellow',
			'yellow-card' === $slug                                                       => 'yellow',
			'red-card' === $slug && ( str_contains( $t, 'second' ) || str_contains( $t, 'yellow' ) ) => 'second-yellow',
			'red-card' === $slug                                                          => 'red',
			'substitution' === $slug                                                      => 'sub',
			str_contains( $slug, 'var' )                                                  => 'var',
			default                                                                       => '',
		};
	}

	/**
	 * The score at half-time ("0–1"), from the goals before it.
	 *
	 * @param array<int,array<string,string>> $events Stored events.
	 */
	public static function half_time( array $events ): string {
		$score = [ 'home' => 0, 'away' => 0 ];
		foreach ( $events as $event ) {
			if ( self::is_goal( $event ) && self::sort_key( $event['minute'] ) < 46 ) {
				++$score[ self::scoring_side( $event ) ];
			}
		}
		return $score['home'] . '–' . $score['away'];
	}

	/** Orders minutes: before kick-off, 1…45, 45+n, HT, 46…90, 90+n, extra time, FT. */
	public static function sort_key( string $minute ): float {
		if ( '' === $minute ) {
			return -1.0;
		}
		if ( 'HT' === $minute ) {
			return 45.99;
		}
		if ( 'FT' === $minute ) {
			return 999.0;
		}
		$parts = explode( '+', $minute );
		return (float) (int) $parts[0] + ( isset( $parts[1] ) ? (int) $parts[1] / 100 : 0 );
	}

	/** Whether an event put the ball in the net (an own goal counts for the other side). */
	public static function is_goal( array $event ): bool {
		return in_array( $event['type'] ?? '', [ 'goal', 'penalty', 'own-goal' ], true );
	}

	/** The side a goal counts for. */
	public static function scoring_side( array $event ): string {
		$side = (string) ( $event['side'] ?? 'home' );
		return 'own-goal' === ( $event['type'] ?? '' ) ? ( 'home' === $side ? 'away' : 'home' ) : $side;
	}

	/**
	 * The events with the running score on each goal ("0–1").
	 *
	 * @param array<int,array<string,string>> $events Stored events, in minute order.
	 * @return array<int,array<string,string>>
	 */
	public static function with_score( array $events ): array {
		$home = 0;
		$away = 0;
		foreach ( $events as $i => $event ) {
			if ( self::is_goal( $event ) ) {
				'home' === self::scoring_side( $event ) ? ++$home : ++$away;
				$events[ $i ]['score'] = $home . '–' . $away;
			}
		}
		return $events;
	}

	/**
	 * The scorers under each team, set as a newspaper results line does: "T. Conway 34, 71 pen" (a player's goals
	 * together, minutes without marks, "pen" and "og" after the minute, players apart by commas).
	 *
	 * @param array<int,array<string,string>> $events Stored events, in minute order.
	 * @return array{home:string,away:string}
	 */
	public static function scorers( array $events, bool $listed = false ): array {
		$names = [ 'home' => [], 'away' => [] ];
		foreach ( $events as $event ) {
			if ( ! self::is_goal( $event ) ) {
				continue;
			}
			$mark = [ 'penalty' => ' pen', 'own-goal' => ' og' ][ $event['type'] ] ?? '';
			$side = self::scoring_side( $event );
			$name = '' !== $event['player'] ? $event['player'] : '?';
			$names[ $side ][ $name ][] = $event['minute'] . $mark;
		}
		if ( $listed ) {
			// One per line, as a scoreboard sets them: "T. Small (59′)", "L. Castledine (24′, 80′ pen)".
			$short = static fn( string $name ) => (string) preg_replace( '/^(\p{L})\S*\s+(?=\S)/u', '$1. ', $name );
			$list  = fn( array $players ) => implode( "\n", array_map( fn( $name, $minutes ) => $short( (string) $name ) . ' (' . implode( ', ', array_map( fn( $m ) => (string) preg_replace( '/^([\d+]+)/', '$1′', (string) $m ), $minutes ) ) . ')', array_keys( $players ), $players ) );
			return [ 'home' => $list( $names['home'] ), 'away' => $list( $names['away'] ) ];
		}
		$line = fn( array $players ) => implode( ', ', array_map( fn( $name, $minutes ) => $name . ' ' . implode( ', ', $minutes ), array_keys( $players ), $players ) );
		return [ 'home' => $line( $names['home'] ), 'away' => $line( $names['away'] ) ];
	}
}
