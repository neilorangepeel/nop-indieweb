<?php
declare( strict_types=1 );

use NOP\IndieWeb\Football\Match_Events;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../includes/football/class-match-events.php';

final class MatchEventsTest extends TestCase {

	/** ESPN summary keyEvents: Wrexham (home, id 1) v Middlesbrough (away, id 2), with the shape of 12 Dec 2026's feed. */
	private function response(): array {
		$e = fn( $clock, $team, $slug, $text, ...$people ) => [
			'type'         => [ 'type' => $slug, 'text' => $text ],
			'clock'        => [ 'displayValue' => $clock ],
			'team'         => [ 'id' => (string) $team ],
			'participants' => array_map( fn( $n ) => [ 'athlete' => [ 'displayName' => $n ] ], $people ),
		];
		return [
			[ 'type' => [ 'type' => 'kickoff', 'text' => 'Kickoff' ], 'clock' => [ 'displayValue' => '' ] ],
			$e( "71'", 2, 'goal', 'Goal', 'H. Hackney' ),
			$e( "23'", 1, 'yellow-card', 'Yellow Card', 'J. Greaves' ),
			$e( "33'", 2, 'goal---header', 'Goal - Header', 'T. Conway', 'H. Hackney' ),
			[ 'type' => [ 'type' => 'halftime', 'text' => 'Halftime' ], 'clock' => [ 'displayValue' => "45'+3'" ] ],
			$e( "45'+2'", 1, 'red-card', 'Red Card - Second Yellow', 'J. Greaves' ),
			$e( "58'", 1, 'penalty---scored', 'Penalty - Scored', 'S. Okafor' ),
			$e( "78'", 2, 'substitution', 'Substitution', 'M. Barlow', 'T. Conway' ),
			$e( "88'", 1, 'penalty---missed', 'Penalty - Missed', 'S. Okafor' ),
			$e( "90'+3'", 1, 'own-goal', 'Own Goal', 'P. Dyer' ),
			$e( "20'", 1, 'start-delay', 'Start Delay' ),
			'junk',
		];
	}

	public function test_normalises_and_orders_by_minute(): void {
		$events = Match_Events::from_espn( $this->response(), '1' );
		$this->assertSame( [ '23', '33', '45+2', '58', '71', '78', '88', '90+3' ], array_column( $events, 'minute' ) );
		$this->assertSame( [ 'yellow', 'goal', 'second-yellow', 'penalty', 'goal', 'sub', 'missed-penalty', 'own-goal' ], array_column( $events, 'type' ) );
		$this->assertSame( 'away', $events[1]['side'] );
		$this->assertSame( 'H. Hackney', $events[1]['assist'] );
		// A substitution: the player going off, and the one coming on as its assist.
		$this->assertSame( [ 'T. Conway', 'M. Barlow' ], [ $events[5]['player'], $events[5]['assist'] ] );
		$this->assertSame( '', $events[3]['assist'] );
		$this->assertSame( 'Goal - Header', $events[1]['detail'] );
	}

	public function test_half_time_score(): void {
		$this->assertSame( '0–1', Match_Events::half_time( Match_Events::from_espn( $this->response(), '1' ) ) );
	}

	public function test_running_score_counts_own_goals_for_the_other_side(): void {
		$events = Match_Events::with_score( Match_Events::from_espn( $this->response(), '1' ) );
		$scores = array_values( array_filter( array_map( fn( $e ) => $e['score'] ?? null, $events ) ) );
		$this->assertSame( [ '0–1', '1–1', '1–2', '1–3' ], $scores );
		$this->assertArrayNotHasKey( 'score', $events[6] ); // a missed penalty is not a goal
	}

	public function test_scorers_per_side(): void {
		$scorers = Match_Events::scorers( Match_Events::from_espn( $this->response(), '1' ) );
		$this->assertSame( 'S. Okafor 58 pen', $scorers['home'] );
		$this->assertSame( 'T. Conway 33, H. Hackney 71, P. Dyer 90+3 og', $scorers['away'] );
	}

	public function test_scorers_listed_one_a_line_with_initials(): void {
		$scorers = Match_Events::scorers( Match_Events::from_espn( $this->response(), '1' ), true );
		$this->assertSame( 'S. Okafor (58′ pen)', $scorers['home'] );
		$this->assertSame( "T. Conway (33′)\nH. Hackney (71′)\nP. Dyer (90+3′ og)", $scorers['away'] );
	}

	public function test_same_player_twice_shares_a_name(): void {
		$events = [
			[ 'minute' => '12', 'type' => 'goal', 'side' => 'home', 'player' => 'Conway', 'assist' => '', 'detail' => '' ],
			[ 'minute' => '80', 'type' => 'penalty', 'side' => 'home', 'player' => 'Conway', 'assist' => '', 'detail' => '' ],
		];
		$this->assertSame( 'Conway 12, 80 pen', Match_Events::scorers( $events )['home'] );
	}

	public function test_sort_key(): void {
		$order = [ '', '1', '45', '45+3', 'HT', '46', '90', '90+5', '105', 'FT' ];
		$keys  = array_map( [ Match_Events::class, 'sort_key' ], $order );
		$sorted = $keys;
		sort( $sorted );
		$this->assertSame( $sorted, $keys );
	}
}
