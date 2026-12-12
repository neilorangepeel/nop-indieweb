<?php
/**
 * Logbook Years — server-side render.
 *
 * On this day (?on=12-12: today's date in every year), then every year the Logbook spans, newest first, each a
 * filter link (?when=2012) with its count among the other filters, in the same markup as the kind pills (a link
 * with a .nop-wall-count), so a theme styles them alike. A chosen year shows instead its months (?when=2012-05);
 * choosing it again goes back to every year. A choice that would leave nothing is marked is-empty, as the pills
 * are. Browse swaps the wall in place. Renders nothing away from the Logbook.
 */

declare( strict_types=1 );

// Prevent direct file access.
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

use NOP\IndieWeb\Browse\Wall_Filters as Filters;
use NOP\IndieWeb\Kind\Logbook;

if ( ! Logbook::is_logbook() ) {
	return;
}

$when  = Filters::when();
$day   = Filters::day();
$year  = substr( $when, 0, 4 );
$kinds = Filters::kinds();
$tags  = Filters::tags();
$words = implode( ' ', Filters::words() );
$from  = Filters::from();

$pill = static function ( string $text, int $n, string $href, bool $on, string $aria ): string {
	$attrs = $on ? ' aria-current="true" class="is-current"' : ( 0 === $n ? ' aria-disabled="true" tabindex="-1" class="is-empty"' : '' );
	return sprintf(
		'<li><a href="%1$s" rel="nofollow" aria-label="%2$s"%3$s>%4$s<span class="nop-wall-count">%5$s</span></a></li>',
		esc_url( $href ),
		esc_attr( $aria ),
		$attrs, // Fixed markup above.
		esc_html( $text ),
		esc_html( number_format_i18n( $n ) )
	);
};
/* translators: 1: a year, month or day, 2: number of entries */
$aria = static fn( string $name, int $n ): string => sprintf( _n( '%1$s, %2$s entry', '%1$s, %2$s entries', $n, 'nop-indieweb' ), $name, number_format_i18n( $n ) );

// On this day: today (or the day chosen), counted among the other filters. A day has its own month, so choosing it
// keeps a chosen year but lets go of a chosen month.
$the_day = '' !== $day ? $day : wp_date( 'm-d' );
$day_n   = Filters::count( $kinds, $tags, $words, $year, $the_day, $from );
$items   = $pill( __( 'On this day', 'nop-indieweb' ), $day_n, Filters::url( [ Filters::DAY => '' !== $day ? '' : $the_day, Filters::WHEN => $year ] ), '' !== $day, $aria( Filters::day_label( $the_day ), $day_n ) );

if ( '' !== $year ) {
	// A year chosen: the year itself (choosing it again clears it), then its months.
	$months  = Filters::periods( $kinds, $tags, $words, $year, $day, $from );
	$year_n  = array_sum( $months );
	$items  .= $pill( $year, $year_n, Filters::url( [ Filters::WHEN => strlen( $when ) > 4 ? $year : '' ] ), 4 === strlen( $when ), $aria( $year, $year_n ) );
	foreach ( range( 1, 12 ) as $m ) {
		$value  = sprintf( '%s-%02d', $year, $m );
		$n      = $months[ $m ] ?? 0;
		$on     = $value === $when;
		$items .= $pill( wp_date( 'M', (int) strtotime( $value . '-01 12:00 UTC' ), new DateTimeZone( 'UTC' ) ), $n, Filters::url( [ Filters::WHEN => $on ? $year : $value ] ), $on, $aria( Filters::when_label( $value ), $n ) );
	}
} else {
	// Every year the Logbook spans, newest first, so the list stays put while the other filters change.
	$counts = Filters::periods( $kinds, $tags, $words, '', $day, $from );
	$all    = array_keys( Filters::periods( [], [] ) );
	$first  = $all ? min( $all ) : (int) wp_date( 'Y' );
	foreach ( range( max( (int) wp_date( 'Y' ), $all ? max( $all ) : 0 ), $first ) as $y ) {
		$n      = $counts[ $y ] ?? 0;
		$items .= $pill( (string) $y, $n, Filters::url( [ Filters::WHEN => (string) $y ] ), false, $aria( (string) $y, $n ) );
	}
}

printf(
	'<nav %1$s><ul>%2$s</ul></nav>',
	get_block_wrapper_attributes( [ 'class' => 'nop-years', 'aria-label' => __( 'When', 'nop-indieweb' ) ] ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- core escapes the wrapper attributes.
	$items // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped as built above.
);
