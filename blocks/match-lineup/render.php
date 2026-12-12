<?php
/**
 * Match Line-ups: both sides on one pitch, as a programme draws it. Narrow: the home side at the top, its goalkeeper on
 * the top line, attacking down; the away side from the bottom, attacking up. With room (style.css, a container query)
 * the pitch turns on its side: home on the left attacking right, away on the right attacking left. Either way each side laid out by its formation
 * (Match_Lineup::lines). Every player is a shirt number and surname, marked as the match goes on: a ball per goal and a
 * card before the name, the minute they went off under it. Under the pitch, who came on. Nothing until ESPN has the line-ups.
 *
 * @var array    $attributes Block attributes.
 * @var WP_Block $block      Block instance.
 */

declare( strict_types=1 );

use NOP\IndieWeb\Football\Match_Lineup;
use NOP\IndieWeb\Post_Meta\Entry_Fields;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

$nop_match_id = (int) ( $block->context['postId'] ?? get_the_ID() );
$nop_lineups  = get_post_meta( $nop_match_id, 'nop_indieweb_match_lineups', true );
if ( ! $nop_match_id || 'match' !== get_post_meta( $nop_match_id, 'nop_indieweb_post_kind', true ) || ! is_array( $nop_lineups ) || empty( $nop_lineups['home'] ) || empty( $nop_lineups['away'] ) ) {
	return;
}

$nop_events = get_post_meta( $nop_match_id, 'nop_indieweb_match_events', true );
$nop_marks  = Match_Lineup::marks( is_array( $nop_events ) ? $nop_events : [] );

// A ball (the ink, so it follows the theme) for a goal; an own goal is the same ball, ringed.
$nop_ball = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M8 4.8l3 2.2-1.1 3.6H6.1L5 7z" fill="currentColor"/><path d="M8 4.8V1M11 7l3.7-1.2M9.9 10.6l2.2 3M6.1 10.6l-2.2 3M5 7L1.3 5.8" stroke="currentColor" stroke-width="1.2"/></svg>';

// Before a player's name: a ball per goal and their card, each with words for screen readers.
$nop_icons = static function ( string $name ) use ( $nop_marks, $nop_ball ): string {
	$m     = $nop_marks[ $name ] ?? [];
	$icons = '';
	foreach ( $m['goals'] ?? [] as $minute ) {
		/* translators: %s: minute, e.g. 24 */
		$icons .= '<span class="nop-match-lineup__mark is-goal">' . $nop_ball . '<span class="screen-reader-text">' . esc_html( sprintf( __( 'Goal, %s′:', 'nop-indieweb' ), $minute ) ) . '</span></span>';
	}
	foreach ( $m['own_goals'] ?? [] as $minute ) {
		/* translators: %s: minute, e.g. 24 */
		$icons .= '<span class="nop-match-lineup__mark is-own-goal">' . $nop_ball . '<span class="screen-reader-text">' . esc_html( sprintf( __( 'Own goal, %s′:', 'nop-indieweb' ), $minute ) ) . '</span></span>';
	}
	if ( '' !== ( $m['card'] ?? '' ) ) {
		$icons .= '<span class="nop-match-lineup__mark is-' . esc_attr( $m['card'] ) . '"><span class="screen-reader-text">' . esc_html( 'red' === $m['card'] ? __( 'Sent off:', 'nop-indieweb' ) : __( 'Booked:', 'nop-indieweb' ) ) . '</span></span>';
	}
	return $icons;
};

$nop_player = static function ( array $p ) use ( $nop_marks, $nop_icons ): string {
	$off = (string) ( $nop_marks[ $p['name'] ]['off'] ?? '' );
	return sprintf(
		'<li class="nop-match-lineup__player"><span class="nop-match-lineup__number">%1$s</span><span class="nop-match-lineup__name" title="%2$s">%3$s%4$s</span>%5$s</li>',
		esc_html( $p['jersey'] ),
		esc_attr( $p['name'] ),
		$nop_icons( $p['name'] ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped inside.
		esc_html( Match_Lineup::surname( $p['name'] ) ),
		'' === $off ? '' : sprintf(
			'<span class="nop-match-lineup__off"><span aria-hidden="true">↓%1$s</span><span class="screen-reader-text">%2$s</span></span>',
			esc_html( $off . '′' ),
			/* translators: %s: minute, e.g. 61 */
			esc_html( sprintf( __( ', off on %s′', 'nop-indieweb' ), $off ) )
		)
	);
};

$nop_html = '';
$nop_subs = '';
foreach ( [ 'home', 'away' ] as $nop_side ) {
	$nop_team  = $nop_lineups[ $nop_side ];
	$nop_lines = Match_Lineup::lines( $nop_team );
	if ( 'away' === $nop_side ) {
		// Attacking up the page: its forwards meet the home side's at halfway, its right is the reader's right.
		$nop_lines = array_map( 'array_reverse', array_reverse( $nop_lines ) );
	}
	$nop_code  = (string) Entry_Fields::value( 'match_' . $nop_side . '_code', $nop_match_id );
	$nop_label = trim( $nop_code . ' ' . ( $nop_team['formation'] ?? '' ) );
	$nop_html .= sprintf(
		'<div class="nop-match-lineup__team is-%1$s"><p class="nop-match-lineup__label">%2$s</p><ol class="nop-match-lineup__lines">%3$s</ol></div>',
		esc_attr( $nop_side ),
		esc_html( $nop_label ),
		implode( '', array_map( fn( $line ) => '<li class="nop-match-lineup__line"><ul>' . implode( '', array_map( $nop_player, $line ) ) . '</ul></li>', $nop_lines ) )
	);
	// Who came on, in the order they did.
	$nop_on = [];
	foreach ( (array) ( $nop_team['players'] ?? [] ) as $nop_p ) {
		$nop_min = (string) ( $nop_marks[ $nop_p['name'] ]['on'] ?? '' );
		if ( '' !== $nop_min ) {
			$nop_on[ $nop_p['name'] ] = $nop_min;
		}
	}
	uasort( $nop_on, fn( $a, $b ) => \NOP\IndieWeb\Football\Match_Events::sort_key( $a ) <=> \NOP\IndieWeb\Football\Match_Events::sort_key( $b ) );
	if ( $nop_on ) {
		// A sub who then scored or was booked carries the icons here, the one place they appear.
		$nop_subs .= sprintf(
			'<p class="nop-match-lineup__subs"><strong>%1$s</strong> %2$s</p>',
			/* translators: %s: the side's code, e.g. BORO */
			esc_html( sprintf( __( '%s on:', 'nop-indieweb' ), $nop_code ) ),
			implode( ', ', array_map( fn( $name, $min ) => '<span class="nop-match-lineup__sub">' . $nop_icons( (string) $name ) . esc_html( Match_Lineup::surname( (string) $name ) . ' ' . $min . '′' ) . '</span>', array_keys( $nop_on ), $nop_on ) )
		);
	}
}

printf(
	'<figure %1$s><div class="nop-match-lineup__pitch">%2$s</div>%3$s</figure>',
	get_block_wrapper_attributes( [ 'class' => 'nop-match-lineup', 'aria-label' => esc_attr__( 'Line-ups', 'nop-indieweb' ) ] ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	$nop_html, // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped above.
	'' !== $nop_subs ? '<figcaption class="nop-match-lineup__bench">' . $nop_subs . '</figcaption>' : '' // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped above.
);
