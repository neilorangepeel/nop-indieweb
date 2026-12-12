<?php
/**
 * Match Line-ups: both sides on one pitch, as a programme draws it. Narrow: the home side at the top, its goalkeeper on
 * the top line, attacking down; the away side from the bottom, attacking up. With room (style.css, a container query)
 * the pitch turns on its side: home on the left attacking right, away on the right attacking left. Either way each side laid out by its formation
 * (Match_Lineup::lines). Every player is a shirt number and surname, marked as the match goes on: a ball per goal, a
 * card, the minute they went off. Under the pitch, who came on. Nothing until ESPN has the line-ups.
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

// A player's goals, card and the minute they went off, as small marks (each with words for screen readers).
$nop_marks_html = static function ( string $name ) use ( $nop_marks ): string {
	$m     = $nop_marks[ $name ] ?? [];
	$marks = '';
	foreach ( $m['goals'] ?? [] as $minute ) {
		/* translators: %s: minute, e.g. 24 */
		$marks .= '<span class="nop-match-lineup__mark is-goal"><span class="screen-reader-text">' . esc_html( sprintf( __( 'Goal, %s′', 'nop-indieweb' ), $minute ) ) . '</span></span>';
	}
	foreach ( $m['own_goals'] ?? [] as $minute ) {
		/* translators: %s: minute, e.g. 24 */
		$marks .= '<span class="nop-match-lineup__mark is-own-goal"><span class="screen-reader-text">' . esc_html( sprintf( __( 'Own goal, %s′', 'nop-indieweb' ), $minute ) ) . '</span></span>';
	}
	if ( '' !== ( $m['card'] ?? '' ) ) {
		$marks .= '<span class="nop-match-lineup__mark is-' . esc_attr( $m['card'] ) . '"><span class="screen-reader-text">' . esc_html( 'red' === $m['card'] ? __( 'Sent off', 'nop-indieweb' ) : __( 'Booked', 'nop-indieweb' ) ) . '</span></span>';
	}
	if ( '' !== ( $m['off'] ?? '' ) ) {
		/* translators: %s: minute, e.g. 61 */
		$marks .= '<span class="nop-match-lineup__mark is-off"><span aria-hidden="true">↓</span>' . esc_html( $m['off'] . '′' ) . '<span class="screen-reader-text">' . esc_html( sprintf( __( ', off on %s′', 'nop-indieweb' ), $m['off'] ) ) . '</span></span>';
	}
	return '' !== $marks ? '<span class="nop-match-lineup__marks">' . $marks . '</span>' : '';
};

$nop_player = static function ( array $p ) use ( $nop_marks_html ): string {
	return sprintf(
		'<li class="nop-match-lineup__player"><span class="nop-match-lineup__number">%1$s</span><span class="nop-match-lineup__name" title="%2$s">%3$s</span>%4$s</li>',
		esc_html( $p['jersey'] ),
		esc_attr( $p['name'] ),
		esc_html( Match_Lineup::surname( $p['name'] ) ),
		$nop_marks_html( $p['name'] ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped inside.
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
		// A sub who then scored or was booked carries the marks here, the one place they appear.
		$nop_subs .= sprintf(
			'<p class="nop-match-lineup__subs"><strong>%1$s</strong> %2$s</p>',
			/* translators: %s: the side's code, e.g. BORO */
			esc_html( sprintf( __( '%s on:', 'nop-indieweb' ), $nop_code ) ),
			implode( ', ', array_map( fn( $name, $min ) => '<span class="nop-match-lineup__sub">' . esc_html( Match_Lineup::surname( (string) $name ) . ' ' . $min . '′' ) . str_replace( '<span class="nop-match-lineup__marks">', '<span class="nop-match-lineup__marks is-inline">', $nop_marks_html( (string) $name ) ) . '</span>', array_keys( $nop_on ), $nop_on ) )
		);
	}
}

printf(
	'<figure %1$s><div class="nop-match-lineup__pitch">%2$s</div>%3$s</figure>',
	get_block_wrapper_attributes( [ 'class' => 'nop-match-lineup', 'aria-label' => esc_attr__( 'Line-ups', 'nop-indieweb' ) ] ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	$nop_html, // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped above.
	'' !== $nop_subs ? '<figcaption class="nop-match-lineup__bench">' . $nop_subs . '</figcaption>' : '' // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped above.
);
