<?php
/**
 * Match Timeline: a Match post's takes and its automated events (goals, cards,
 * subs, from ESPN), merged in minute order from kick-off to full
 * time. Takes are h-entries with their own permalinks (the minute links to the
 * take); what the site posts by itself (the events, the full-time take) is set
 * apart in bold, and events have no link.
 *
 * @var array    $attributes Block attributes.
 * @var WP_Block $block      Block instance.
 */

declare( strict_types=1 );

use NOP\IndieWeb\Football\Match_Day;
use NOP\IndieWeb\Football\Match_Events;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

$nop_match_id = (int) ( $block->context['postId'] ?? get_the_ID() );
if ( ! $nop_match_id || 'match' !== get_post_meta( $nop_match_id, 'nop_indieweb_post_kind', true ) ) {
	return;
}

$nop_minute_label = static function ( string $minute ): string {
	return match ( true ) {
		'' === $minute                                => __( 'Pre-match', 'nop-indieweb' ),
		in_array( $minute, [ 'HT', 'FT' ], true )     => $minute,
		default                                       => $minute . '′',
	};
};

$nop_rows = [];
// Key moments: only the goals and cards, each as minute, mark and player, in one line; no takes.
$nop_key = ! empty( $attributes['keyMoments'] );
// Or one stream of the two: the takes alone (the report) or the events alone (the record).
$nop_show = in_array( $attributes['show'] ?? 'all', [ 'takes', 'events' ], true ) ? $attributes['show'] : 'all';

// The takes: an event comes before a take stamped with the same minute (you react to it). Here a take loses the
// minute and score typed at its start (the minute column and the events say them); the full-time take, which links
// to this page on social, reads just the result, its label cell blank.
$nop_ft_take = (int) get_post_meta( $nop_match_id, 'nop_indieweb_match_ft_take', true );
$nop_result  = \NOP\IndieWeb\Post_Meta\Entry_Fields::value( 'match_score_line', $nop_match_id );
foreach ( $nop_key || 'events' === $nop_show ? [] : Match_Day::takes( $nop_match_id ) as $nop_i => $nop_take ) {
	$nop_minute = (string) get_post_meta( $nop_take, 'nop_indieweb_match_minute', true );
	$nop_body   = $nop_take === $nop_ft_take
		// A row like the events': the label cell left blank, the result beside it.
		? sprintf(
			'<p><span class="nop-match-timeline__label"></span><span class="nop-match-timeline__detail">%s</span></p>',
			/* translators: %s: the result, e.g. Wrexham 1–2 Middlesbrough */
			esc_html( sprintf( __( 'Full-time score: %s', 'nop-indieweb' ), (string) $nop_result ) )
		)
		: apply_filters( 'the_content', \NOP\IndieWeb\Football\Match_Clock::strip_typed_lead( (string) get_post_field( 'post_content', $nop_take ) ) );
	// Who said it: the author's face and name, an h-card, on every take but the automated full-time one.
	$nop_author = (int) get_post_field( 'post_author', $nop_take );
	$nop_byline = $nop_take === $nop_ft_take ? '' : sprintf(
		'<a class="nop-match-timeline__author p-author h-card" href="%1$s">%2$s<span class="p-name">%3$s</span></a>',
		esc_url( get_author_posts_url( $nop_author ) ),
		get_avatar( $nop_author, 48, '', '', [ 'class' => 'u-photo', 'extra_attr' => 'aria-hidden="true"' ] ),
		esc_html( get_the_author_meta( 'display_name', $nop_author ) )
	);
	$nop_rows[] = [
		'key'  => Match_Events::sort_key( $nop_minute ) + 0.001,
		'html' => sprintf(
			'<li class="nop-match-timeline__take h-entry%6$s" id="take-%1$d"><a class="nop-match-timeline__minute u-url" href="%2$s"><time class="dt-published" datetime="%3$s">%4$s</time></a><div class="nop-match-timeline__body"><div class="nop-match-timeline__text e-content">%5$s</div>%7$s</div></li>',
			$nop_take,
			esc_url( (string) get_permalink( $nop_take ) ),
			esc_attr( (string) get_post_time( 'c', true, $nop_take ) ),
			esc_html( $nop_minute_label( $nop_minute ) ),
			$nop_body, // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- the post's own rendered content, or escaped above.
			$nop_take === $nop_ft_take ? ' is-automated' : '',
			$nop_byline // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped above; get_avatar() escapes its own.
		),
	];
}

// The events, worded for a reader: a short bold label ("Goal!", "Yellow card") then the rest, so a theme can set the
// label apart. Substitutions a side makes in the same minute share one row.
$nop_events = get_post_meta( $nop_match_id, 'nop_indieweb_match_events', true );
$nop_teams  = [
	'home' => (string) get_post_meta( $nop_match_id, 'nop_indieweb_match_home', true ),
	'away' => (string) get_post_meta( $nop_match_id, 'nop_indieweb_match_away', true ),
];
$nop_merged = [];
foreach ( Match_Events::with_score( is_array( $nop_events ) ? $nop_events : [] ) as $nop_event ) {
	$nop_last = end( $nop_merged );
	if ( 'sub' === ( $nop_event['type'] ?? '' ) && $nop_last && 'sub' === $nop_last['type']
		&& $nop_last['minute'] === ( $nop_event['minute'] ?? '' ) && $nop_last['side'] === ( $nop_event['side'] ?? '' ) ) {
		$nop_merged[ array_key_last( $nop_merged ) ]['subs'][] = $nop_event;
		continue;
	}
	$nop_event['subs'] = [ $nop_event ];
	$nop_merged[]      = $nop_event;
}
foreach ( 'takes' === $nop_show ? [] : $nop_merged as $nop_event ) {
	$nop_team   = $nop_teams[ $nop_event['side'] ?? 'home' ] ?? '';
	$nop_player = (string) ( $nop_event['player'] ?? '' );
	$nop_assist = (string) ( $nop_event['assist'] ?? '' );
	$nop_score  = (string) ( $nop_event['score'] ?? '' );
	$nop_for    = $nop_teams[ Match_Events::scoring_side( $nop_event ) ] ?? '';
	$nop_swaps  = implode( ', ', array_map(
		/* translators: 1: player coming on, 2: player going off */
		static fn( $s ) => sprintf( __( '%1$s for %2$s', 'nop-indieweb' ), (string) ( $s['assist'] ?? '' ), (string) ( $s['player'] ?? '' ) ),
		$nop_event['subs']
	) );
	[ $nop_label, $nop_text ] = match ( $nop_event['type'] ?? '' ) {
		'goal'           => [
			__( 'Goal!', 'nop-indieweb' ),
			/* translators: 1: team, 2: scorer */
			sprintf( __( '%1$s. %2$s', 'nop-indieweb' ), $nop_team, $nop_player )
				/* translators: %s: the player who made the assist */
				. ( '' !== $nop_assist ? sprintf( __( ', assisted by %s', 'nop-indieweb' ), $nop_assist ) : '' ),
		],
		/* translators: 1: team, 2: scorer */
		'penalty'        => [ __( 'Penalty scored!', 'nop-indieweb' ), sprintf( __( '%1$s. %2$s', 'nop-indieweb' ), $nop_team, $nop_player ) ],
		/* translators: 1: team the goal counts for, 2: the player who put it in his own net */
		'own-goal'       => [ __( 'Own goal.', 'nop-indieweb' ), sprintf( __( '%1$s. %2$s', 'nop-indieweb' ), $nop_for, $nop_player ) ],
		/* translators: 1: player, 2: team */
		'missed-penalty' => [ __( 'Penalty missed', 'nop-indieweb' ), sprintf( __( '%1$s, %2$s', 'nop-indieweb' ), $nop_player, $nop_team ) ],
		/* translators: 1: player, 2: team */
		'yellow'         => [ __( 'Yellow card', 'nop-indieweb' ), sprintf( __( '%1$s, %2$s', 'nop-indieweb' ), $nop_player, $nop_team ) ],
		/* translators: 1: player, 2: team */
		'second-yellow'  => [ __( 'Second yellow, sent off', 'nop-indieweb' ), sprintf( __( '%1$s, %2$s', 'nop-indieweb' ), $nop_player, $nop_team ) ],
		/* translators: 1: player, 2: team */
		'red'            => [ __( 'Red card', 'nop-indieweb' ), sprintf( __( '%1$s, %2$s', 'nop-indieweb' ), $nop_player, $nop_team ) ],
		'sub'            => [
			_n( 'Substitution', 'Substitutions', count( $nop_event['subs'] ), 'nop-indieweb' ),
			/* translators: 1: team, 2: who came on for whom, e.g. Joseph for Strelec, Sarmiento for Castledine */
			sprintf( __( '%1$s: %2$s', 'nop-indieweb' ), $nop_team, $nop_swaps ),
		],
		/* translators: 1: team, 2: the decision, e.g. Goal cancelled */
		'var'            => [ __( 'VAR', 'nop-indieweb' ), sprintf( __( '%1$s: %2$s', 'nop-indieweb' ), $nop_team, (string) ( $nop_event['detail'] ?? '' ) ) ],
		default          => [ '', '' ],
	};
	if ( '' === $nop_label ) {
		continue;
	}
	// What the label column shows: the shorthand (a ball and the score, the card itself, "Subs"); the full label above
	// is what a screen reader hears.
	$nop_ball  = '<svg class="nop-match-timeline__ball" viewBox="0 0 256 256" width="16" height="16" fill="currentColor" aria-hidden="true" focusable="false"><path d="' . esc_attr( \NOP\IndieWeb\Kind\Kind_Icons::path( 'match' ) ) . '"/></svg>';
	$nop_card  = static fn( string $colour ): string => '<span class="nop-match-timeline__card is-' . $colour . '"></span>';
	$nop_short = match ( $nop_event['type'] ?? '' ) {
		'goal'           => $nop_ball,
		'penalty'        => $nop_ball . ' ' . esc_html_x( 'pen', 'a goal from a penalty, shorthand', 'nop-indieweb' ),
		'own-goal'       => $nop_ball . ' ' . esc_html_x( 'og', 'own goal, shorthand', 'nop-indieweb' ),
		'missed-penalty' => esc_html_x( 'Pen missed', 'shorthand', 'nop-indieweb' ),
		'yellow'         => $nop_card( 'yellow' ),
		'second-yellow'  => $nop_card( 'yellow' ) . $nop_card( 'red' ),
		'red'            => $nop_card( 'red' ),
		'sub'            => esc_html( _nx( 'Sub', 'Subs', count( $nop_event['subs'] ), 'substitution, shorthand', 'nop-indieweb' ) ),
		default          => esc_html( $nop_label ),
	};
	$nop_minute = (string) ( $nop_event['minute'] ?? '' );
	if ( $nop_key ) {
		if ( in_array( $nop_event['type'] ?? '', [ 'sub', 'var', 'missed-penalty' ], true ) ) {
			continue;
		}
		$nop_rows[] = [
			'key'  => Match_Events::sort_key( $nop_minute ),
			'html' => sprintf(
				'<li class="nop-match-timeline__moment is-%1$s"><span class="nop-match-timeline__minute">%2$s</span> <span class="nop-match-timeline__short" aria-hidden="true">%3$s</span><span class="screen-reader-text">%4$s</span> %5$s</li>',
				esc_attr( (string) $nop_event['type'] ),
				esc_html( $nop_minute_label( $nop_minute ) ),
				$nop_short, // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- built from escaped parts above.
				esc_html( $nop_label ),
				esc_html( $nop_player )
			),
		];
		continue;
	}
	$nop_rows[] = [
		'key'  => Match_Events::sort_key( $nop_minute ),
		'html' => sprintf(
			'<li class="nop-match-timeline__event is-%1$s"><span class="nop-match-timeline__minute">%2$s</span><p class="nop-match-timeline__text"><strong class="nop-match-timeline__label"><span class="nop-match-timeline__short" aria-hidden="true">%6$s</span><span class="screen-reader-text">%3$s</span>%5$s</strong> <span class="nop-match-timeline__detail">%4$s</span></p></li>',
			esc_attr( (string) $nop_event['type'] ),
			esc_html( $nop_minute_label( $nop_minute ) ),
			esc_html( $nop_label ),
			esc_html( $nop_text ),
			// A goal's label carries the running score ("Goal! 0–1"), so reading down the labels tells the match.
			Match_Events::is_goal( $nop_event ) && '' !== $nop_score ? ' <span class="nop-match-timeline__score">' . esc_html( $nop_score ) . '</span>' : '',
			$nop_short // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- built from escaped parts above.
		),
	];
}

// Half-time, a row of its own once the score at the break is known, set as the full-time row is: HT, the label cell
// blank, "Half-time score: Preston North End 0–1 Middlesbrough".
$nop_ht = (string) get_post_meta( $nop_match_id, 'nop_indieweb_match_ht_score', true );
if ( ! $nop_key && 'takes' !== $nop_show && '' !== $nop_ht ) {
	$nop_rows[] = [
		'key'  => Match_Events::sort_key( 'HT' ) - 0.001, // After the first half's stoppage time, before any take posted at HT.
		'html' => sprintf(
			'<li class="nop-match-timeline__event is-half-time"><span class="nop-match-timeline__minute">%1$s</span><p class="nop-match-timeline__text"><span class="nop-match-timeline__label"></span> <span class="nop-match-timeline__detail">%2$s</span></p></li>',
			esc_html_x( 'HT', 'half-time, shorthand', 'nop-indieweb' ),
			/* translators: %s: the score at half-time, e.g. Preston North End 0–1 Middlesbrough */
			esc_html( sprintf( __( 'Half-time score: %s', 'nop-indieweb' ), "{$nop_teams['home']} {$nop_ht} {$nop_teams['away']}" ) )
		),
	];
}

if ( ! $nop_rows ) {
	return;
}
usort( $nop_rows, fn( $a, $b ) => $a['key'] <=> $b['key'] ); // Stable (PHP 8): takes keep their posting order within a minute.

printf(
	'<ol %1$s>%2$s</ol>',
	get_block_wrapper_attributes( $nop_key
		? [ 'class' => 'nop-match-timeline is-key', 'aria-label' => esc_attr__( 'Key moments', 'nop-indieweb' ) ]
		: [ 'class' => 'nop-match-timeline' . ( 'all' === $nop_show ? '' : ' is-' . $nop_show ), 'aria-label' => esc_attr__( 'The match, minute by minute', 'nop-indieweb' ) ] ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
	implode( '', array_column( $nop_rows, 'html' ) ) // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
);
