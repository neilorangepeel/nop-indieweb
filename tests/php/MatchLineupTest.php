<?php
declare( strict_types=1 );

use NOP\IndieWeb\Football\Match_Lineup;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../includes/football/class-match-lineup.php';

final class MatchLineupTest extends TestCase {

	/** Middlesbrough's starters at Preston, 12 Dec 2026, as ESPN's roster gives them (place, shirt, name, position). */
	private function rosters( string $formation = '4-2-3-1' ): array {
		$p = fn( $place, $jersey, $name, $pos, $starter = true ) => [
			'formationPlace' => (string) $place,
			'jersey'         => (string) $jersey,
			'athlete'        => [ 'displayName' => $name ],
			'position'       => [ 'abbreviation' => $pos ],
			'starter'        => $starter,
		];
		return [ [
			'homeAway'  => 'away',
			'formation' => $formation,
			'roster'    => [
				$p( 0, 22, 'Kyle Joseph', 'SUB', false ),
				$p( 1, 1, 'Radek Vítek', 'G' ),
				$p( 2, 2, 'Callum Brittain', 'RB' ),
				$p( 3, 17, 'Max Arfsten', 'LB' ),
				$p( 4, 10, 'Aidan Morris', 'LM' ),
				$p( 5, 29, 'Adilson Malanda', 'CD-R' ),
				$p( 6, 30, 'Neto Borges', 'CD-L' ),
				$p( 7, 11, 'Amario Cozier-Duberry', 'AM-R' ),
				$p( 8, 6, 'Sebastian Berhalter', 'RM' ),
				$p( 9, 13, 'David Strelec', 'F' ),
				$p( 10, 19, 'Leo Castledine', 'AM' ),
				$p( 11, 9, 'Tommy Conway', 'AM-L' ),
			],
		], 'junk' ];
	}

	private function names( array $lines ): array {
		return array_map( fn( $line ) => array_column( $line, 'name' ), $lines );
	}

	public function test_known_formation_laid_out_by_place(): void {
		$side = Match_Lineup::from_espn( $this->rosters() )['away'];
		$this->assertSame( '4-2-3-1', $side['formation'] );
		$this->assertCount( 12, $side['players'] );
		$this->assertSame( [
			[ 'Radek Vítek' ],
			[ 'Callum Brittain', 'Adilson Malanda', 'Neto Borges', 'Max Arfsten' ],
			[ 'Sebastian Berhalter', 'Aidan Morris' ],
			[ 'Amario Cozier-Duberry', 'Leo Castledine', 'Tommy Conway' ],
			[ 'David Strelec' ],
		], $this->names( Match_Lineup::lines( $side ) ) );
	}

	public function test_unknown_formation_falls_back_to_positions(): void {
		$lines = $this->names( Match_Lineup::lines( Match_Lineup::from_espn( $this->rosters( '4-4-1-1' ) )['away'] ) );
		$this->assertSame( [ 'Radek Vítek' ], $lines[0] );
		$this->assertSame( [ 'Callum Brittain', 'Adilson Malanda', 'Neto Borges', 'Max Arfsten' ], $lines[1] );
		$this->assertCount( 5, $lines );
		$this->assertSame( 11, array_sum( array_map( 'count', $lines ) ) );
	}

	public function test_marks_from_events(): void {
		$marks = Match_Lineup::marks( [
			[ 'minute' => '24', 'type' => 'goal', 'player' => 'Leo Castledine', 'assist' => 'Callum Brittain' ],
			[ 'minute' => '49', 'type' => 'yellow', 'player' => 'Andrew Hughes', 'assist' => '' ],
			[ 'minute' => '61', 'type' => 'sub', 'player' => 'Leo Castledine', 'assist' => 'Jeremy Sarmiento' ],
			[ 'minute' => '70', 'type' => 'second-yellow', 'player' => 'Andrew Hughes', 'assist' => '' ],
		] );
		$this->assertSame( [ '24' ], $marks['Leo Castledine']['goals'] );
		$this->assertSame( '61', $marks['Leo Castledine']['off'] );
		$this->assertSame( '61', $marks['Jeremy Sarmiento']['on'] );
		$this->assertSame( 'red', $marks['Andrew Hughes']['card'] );
		$this->assertArrayNotHasKey( 'Callum Brittain', $marks ); // An assist is not a mark.
	}

	public function test_surname(): void {
		$this->assertSame( 'Cozier-Duberry', Match_Lineup::surname( 'Amario Cozier-Duberry' ) );
		$this->assertSame( 'Borges', Match_Lineup::surname( 'Neto Borges' ) );
		$this->assertSame( 'Vitinha', Match_Lineup::surname( 'Vitinha' ) );
	}
}
