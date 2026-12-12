<?php
declare( strict_types=1 );

namespace NOP\IndieWeb\Football;

// Prevent direct file access.
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Line-ups from ESPN's match summary (`rosters`), in the shape stored on a match post, and the formation's lines for the
 * pitch (blocks/match-lineup). No WordPress, so it is unit-tested in tests/php/MatchLineupTest.php.
 *
 * Stored per side: formation ("4-2-3-1") and players, each {place, jersey, name, position, starter}. ESPN numbers a
 * starter's spot the Opta way, fixed per formation, so PLACES lays the known formations out line by line; any other
 * formation falls back to the players' positions (G, CD-L, RB, DM, AM-R, F…) sorted from the goal outwards.
 */
class Match_Lineup {

	/**
	 * Formation places line by line from the goal out, each line from the team's right to its left. Checked against
	 * ESPN's line-ups (12 Dec 2026: Preston 3-4-2-1, Middlesbrough 4-2-3-1); add one when a formation looks wrong.
	 */
	const PLACES = [
		'4-2-3-1' => [ [ 2, 5, 6, 3 ], [ 8, 4 ], [ 7, 10, 11 ], [ 9 ] ],
		'3-4-2-1' => [ [ 6, 5, 4 ], [ 2, 7, 8, 3 ], [ 10, 11 ], [ 9 ] ],
	];

	/**
	 * @param array<mixed> $rosters The summary's `rosters` list.
	 * @return array<string,array{formation:string,players:array<int,array{place:int,jersey:string,name:string,position:string,starter:bool}>}>
	 */
	public static function from_espn( array $rosters ): array {
		$sides = [];
		foreach ( $rosters as $team ) {
			$side = is_array( $team ) ? (string) ( $team['homeAway'] ?? '' ) : '';
			if ( ! in_array( $side, [ 'home', 'away' ], true ) || empty( $team['roster'] ) || ! is_array( $team['roster'] ) ) {
				continue;
			}
			$players = [];
			foreach ( $team['roster'] as $p ) {
				if ( ! is_array( $p ) || '' === (string) ( $p['athlete']['displayName'] ?? '' ) ) {
					continue;
				}
				$players[] = [
					'place'    => (int) ( $p['formationPlace'] ?? 0 ),
					'jersey'   => (string) ( $p['jersey'] ?? '' ),
					'name'     => (string) $p['athlete']['displayName'],
					'position' => (string) ( $p['position']['abbreviation'] ?? '' ),
					'starter'  => ! empty( $p['starter'] ),
				];
			}
			$sides[ $side ] = [ 'formation' => (string) ( $team['formation'] ?? '' ), 'players' => $players ];
		}
		return $sides;
	}

	/**
	 * The starters in lines, the goalkeeper's first, each line from the team's right to its left.
	 *
	 * @param array{formation?:string,players?:array<int,array<string,mixed>>} $side A stored side.
	 * @return array<int,array<int,array<string,mixed>>>
	 */
	public static function lines( array $side ): array {
		$starters = array_values( array_filter( (array) ( $side['players'] ?? [] ), fn( $p ) => ! empty( $p['starter'] ) ) );
		if ( ! $starters ) {
			return [];
		}
		$by_place = array_column( $starters, null, 'place' );
		$places   = self::PLACES[ $side['formation'] ?? '' ] ?? null;
		if ( $places && isset( $by_place[1] ) ) {
			$lines = [ [ $by_place[1] ] ];
			foreach ( $places as $line ) {
				$lines[] = array_values( array_filter( array_map( fn( $n ) => $by_place[ $n ] ?? null, $line ) ) );
			}
			if ( count( $starters ) === array_sum( array_map( 'count', $lines ) ) ) {
				return $lines;
			}
		}
		// Unknown formation (or the places don't add up): sort from the goal outwards by position, cut by the formation.
		usort( $starters, fn( $a, $b ) => [ self::depth( $a['position'] ), $a['place'] ] <=> [ self::depth( $b['position'] ), $b['place'] ] );
		$counts = array_map( 'intval', array_filter( explode( '-', (string) ( $side['formation'] ?? '' ) ) ) );
		if ( 10 !== array_sum( $counts ) || 11 !== count( $starters ) ) {
			$counts = [ count( $starters ) - 1 ];
		}
		$lines = [ [ array_shift( $starters ) ] ];
		foreach ( $counts as $n ) {
			$line = array_splice( $starters, 0, $n );
			usort( $line, fn( $a, $b ) => self::flank( $a['position'] ) <=> self::flank( $b['position'] ) );
			$lines[] = $line;
		}
		return $lines;
	}

	/** How far from the goal a position plays: G, then defenders, holding, central, attacking, forwards. */
	private static function depth( string $position ): int {
		$p = strtoupper( (string) preg_replace( '/-[LR]$/', '', $position ) );
		return match ( true ) {
			'G' === $p || 'GK' === $p                       => 0,
			in_array( $p, [ 'CD', 'CB', 'LB', 'RB', 'D', 'SW' ], true ) => 1,
			in_array( $p, [ 'LWB', 'RWB', 'WB' ], true )       => 2,
			'DM' === $p                                      => 3,
			in_array( $p, [ 'CM', 'LM', 'RM', 'M' ], true )   => 4,
			in_array( $p, [ 'AM', 'LW', 'RW' ], true )        => 5,
			default                                          => 6, // F, CF, ST.
		};
	}

	/** Across the line from the team's right: wide right (RB, RM), centre-right (CD-R), centre, centre-left, wide left. */
	private static function flank( string $position ): int {
		$p = strtoupper( $position );
		return match ( true ) {
			strlen( $p ) > 1 && str_starts_with( $p, 'R' ) => 0,
			str_ends_with( $p, '-R' )                      => 1,
			str_ends_with( $p, '-L' )                      => 3,
			strlen( $p ) > 1 && str_starts_with( $p, 'L' ) => 4,
			default                                        => 2,
		};
	}

	/**
	 * What each player did, from the stored events: goals (with minutes), cards and subs, keyed by name.
	 *
	 * @param array<int,array<string,string>> $events Stored events (Match_Events).
	 * @return array<string,array{goals:string[],own_goals:string[],card:string,off:string,on:string}>
	 */
	public static function marks( array $events ): array {
		$marks = [];
		$add   = function ( string $name ) use ( &$marks ): void {
			$marks[ $name ] ??= [ 'goals' => [], 'own_goals' => [], 'card' => '', 'off' => '', 'on' => '' ];
		};
		foreach ( $events as $e ) {
			$player = (string) ( $e['player'] ?? '' );
			$minute = (string) ( $e['minute'] ?? '' );
			if ( '' === $player ) {
				continue;
			}
			$add( $player );
			switch ( $e['type'] ?? '' ) {
				case 'goal':
				case 'penalty':
					$marks[ $player ]['goals'][] = $minute;
					break;
				case 'own-goal':
					$marks[ $player ]['own_goals'][] = $minute;
					break;
				case 'yellow':
					$marks[ $player ]['card'] = '' === $marks[ $player ]['card'] ? 'yellow' : $marks[ $player ]['card'];
					break;
				case 'second-yellow':
				case 'red':
					$marks[ $player ]['card'] = 'red';
					break;
				case 'sub':
					$marks[ $player ]['off'] = $minute;
					$on                      = (string) ( $e['assist'] ?? '' );
					if ( '' !== $on ) {
						$add( $on );
						$marks[ $on ]['on'] = $minute;
					}
					break;
			}
		}
		return $marks;
	}

	/** The name on a shirt: everything after the first name ("Cozier-Duberry"), or the one name. */
	public static function surname( string $name ): string {
		$parts = preg_split( '/\s+/u', trim( $name ), 2 );
		return is_array( $parts ) && isset( $parts[1] ) ? $parts[1] : trim( $name );
	}
}
