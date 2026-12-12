<?php
declare( strict_types=1 );

namespace NOP\IndieWeb\Cli;

// Prevent direct file access.
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

use NOP\IndieWeb\Football\Match_Day;

/**
 * Start a match by hand, or look up a fixture.
 *
 *   wp nop-indieweb match fixture --date=2026-11-07
 *   wp nop-indieweb match start                    # today's fixture
 *   wp nop-indieweb match start --date=2026-11-04  # a past one, for testing
 *   wp nop-indieweb match sync 5033                # refresh a match from the feed now
 *   wp nop-indieweb match gather 5033              # notes posted around it that aren't takes yet (dry run)
 *   wp nop-indieweb match gather 5033 --apply      # make them takes
 */
class Match_CLI {

	/**
	 * Print the team's fixture on a day.
	 *
	 * [--date=<date>]
	 * : Y-m-d, UK time. Default today.
	 */
	public function fixture( array $args, array $assoc ): void {
		$fixture = Match_Day::fixture_on( $this->time( $assoc ) );
		if ( ! $fixture ) {
			\WP_CLI::error( 'No fixture that day.' );
		}
		\WP_CLI::line( sprintf( '%s v %s, %s, %s, kick-off %s, score %s (fixture %d)', $fixture['home'], $fixture['away'], $fixture['competition'], $fixture['venue'], wp_date( 'D j M Y H:i', $fixture['kickoff'] ), '' !== $fixture['score'] ? $fixture['score'] : 'not known', $fixture['id'] ) );
	}

	/**
	 * Create the match post for a day's fixture (or return the one that exists).
	 *
	 * [--date=<date>]
	 * : Y-m-d, UK time. Default today.
	 */
	public function start( array $args, array $assoc ): void {
		$fixture = Match_Day::fixture_on( $this->time( $assoc ) );
		if ( ! $fixture ) {
			\WP_CLI::error( 'No fixture that day.' );
		}
		$id = Match_Day::create( $fixture );
		if ( ! $id ) {
			\WP_CLI::error( 'Could not create the match post.' );
		}
		Match_Day::sync( $id, true );
		\WP_CLI::success( sprintf( 'Match post %d: %s', $id, get_permalink( $id ) ) );
	}

	/**
	 * Refresh a match post's score, venue and events from the API now.
	 *
	 * <id>
	 * : The match post ID.
	 */
	public function sync( array $args ): void {
		$id = (int) ( $args[0] ?? 0 );
		Match_Day::sync( $id, true );
		$events = get_post_meta( $id, 'nop_indieweb_match_events', true );
		\WP_CLI::success( sprintf( 'Score %s, half-time %s, %d events.', get_post_meta( $id, 'nop_indieweb_match_score', true ) ?: '–', get_post_meta( $id, 'nop_indieweb_match_ht_score', true ) ?: '–', is_array( $events ) ? count( $events ) : 0 ) );
	}

	/**
	 * Make takes of the notes posted around a match that aren't takes yet: with the match hashtag, from an hour
	 * before kick-off to 150 minutes after. Dry run unless --apply.
	 *
	 * <id>
	 * : The match post ID.
	 *
	 * [--apply]
	 * : Make the changes.
	 *
	 * [--any]
	 * : Every note in that time, with the hashtag or not.
	 */
	public function gather( array $args, array $assoc ): void {
		$id    = (int) ( $args[0] ?? 0 );
		$apply = ! empty( $assoc['apply'] );
		$found = Match_Day::gather( $id, $apply, ! empty( $assoc['any'] ) );
		foreach ( $found as $take ) {
			\WP_CLI::line( sprintf( '  %5s  #%d  %s', $take['minute'], $take['id'], $take['text'] ) );
		}
		$n = count( $found );
		\WP_CLI::success( sprintf( $apply ? '%d %s %s.' : 'Dry run: %d %s would become %s. Add --apply.', $n, 1 === $n ? 'note' : 'notes', 1 === $n ? ( $apply ? 'is a take' : 'a take' ) : ( $apply ? 'are takes' : 'takes' ) ) );
	}

	private function time( array $assoc ): int {
		if ( empty( $assoc['date'] ) ) {
			return time();
		}
		$day = \DateTimeImmutable::createFromFormat( '!Y-m-d H:i', (string) $assoc['date'] . ' 12:00', new \DateTimeZone( 'Europe/London' ) );
		if ( ! $day ) {
			\WP_CLI::error( 'Use --date=YYYY-MM-DD.' );
		}
		return $day->getTimestamp();
	}
}
