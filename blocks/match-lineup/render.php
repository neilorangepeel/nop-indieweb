<?php
/**
 * Match Line-ups: a panel per side, home then away, each its own half of a pitch with the keeper at the top attacking
 * down, laid out by its formation (Match_Lineup::lines). The panels sit side by side with room and stack without it
 * (style.css, a grid that wraps), so the pitch never turns. Every player is a shirt number and surname, marked as the
 * match goes on: a ball per goal and a card before the name, the minute they went off under it. Under each half, who
 * came on. Nothing until ESPN has the line-ups.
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

// A goal is the match kind's own ball (Kind_Icons), in the ink so it follows the theme; an own goal is the same ball,
// ringed.
$nop_ball = '<svg viewBox="0 0 256 256" width="16" height="16" fill="currentColor" aria-hidden="true" focusable="false"><path d="' . esc_attr( \NOP\IndieWeb\Kind\Kind_Icons::path( 'match' ) ) . '"/></svg>';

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
foreach ( [ 'home', 'away' ] as $nop_side ) {
	$nop_team = $nop_lineups[ $nop_side ];
	// The side's short name, as the scoreboard sets it (Preston, Boro), its ESPN code where there is none.
	$nop_code = (string) Entry_Fields::value( 'match_' . $nop_side . '_short', $nop_match_id ) ?: (string) Entry_Fields::value( 'match_' . $nop_side . '_code', $nop_match_id );
	// Who came on, in the order they did.
	$nop_on = [];
	foreach ( (array) ( $nop_team['players'] ?? [] ) as $nop_p ) {
		$nop_min = (string) ( $nop_marks[ $nop_p['name'] ]['on'] ?? '' );
		if ( '' !== $nop_min ) {
			$nop_on[ $nop_p['name'] ] = $nop_min;
		}
	}
	uasort( $nop_on, fn( $a, $b ) => \NOP\IndieWeb\Football\Match_Events::sort_key( $a ) <=> \NOP\IndieWeb\Football\Match_Events::sort_key( $b ) );
	// A sub who then scored or was booked carries the icons here, the one place they appear.
	$nop_subs  = $nop_on ? sprintf(
		'<p class="nop-match-lineup__subs"><strong>%1$s</strong> %2$s</p>',
		esc_html__( 'On:', 'nop-indieweb' ),
		implode( ', ', array_map( fn( $name, $min ) => '<span class="nop-match-lineup__sub">' . $nop_icons( (string) $name ) . esc_html( Match_Lineup::surname( (string) $name ) . ' ' . $min . '′' ) . '</span>', array_keys( $nop_on ), $nop_on ) )
	) : '';
	$nop_html .= sprintf(
		'<div class="nop-match-lineup__team is-%1$s"><p class="nop-match-lineup__label"><strong>%2$s</strong> %3$s</p><div class="nop-match-lineup__half"><ol class="nop-match-lineup__lines">%4$s</ol></div>%5$s</div>',
		esc_attr( $nop_side ),
		esc_html( $nop_code ),
		esc_html( (string) ( $nop_team['formation'] ?? '' ) ),
		implode( '', array_map( fn( $line ) => '<li class="nop-match-lineup__line"><ul>' . implode( '', array_map( $nop_player, $line ) ) . '</ul></li>', Match_Lineup::lines( $nop_team ) ) ),
		$nop_subs
	);
}

printf(
	'<figure %1$s>%2$s</figure>',
	get_block_wrapper_attributes( [ 'class' => 'nop-match-lineup', 'aria-label' => esc_attr__( 'Line-ups', 'nop-indieweb' ) ] ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	$nop_html // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped above.
);
