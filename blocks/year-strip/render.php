<?php
/**
 * Logbook Year Strip — server-side render.
 *
 * A bar per year (or, with a year chosen, per month of it), as tall as its share of the entries that match the
 * other filters, so the busy years show at a glance. Each bar is a filter link (?when=2012, ?when=2012-05), which
 * Browse swaps in place like the pills. "On this day" (?on=12-12) is today's date in every year; with it on, the
 * bars show which years have something on that day. Renders nothing away from the Logbook.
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

$when   = Filters::when();
$day    = Filters::day();
$year   = substr( $when, 0, 4 );
$months = '' !== $year && '' === $day;
$words  = implode( ' ', Filters::words() );
$counts = Filters::periods( Filters::kinds(), Filters::tags(), $words, $months ? $year : '', $day );

// The bars stay put while filters change: every year the Logbook spans (to this one), or a year's twelve months.
if ( $months ) {
	$slots = array_map( static fn( int $m ): string => sprintf( '%02d', $m ), range( 1, 12 ) );
} else {
	$all   = array_keys( Filters::periods( [], [] ) );
	$first = $all ? (int) min( $all ) : (int) wp_date( 'Y' );
	$slots = array_map( 'strval', range( $first, max( (int) wp_date( 'Y' ), $all ? (int) max( $all ) : 0 ) ) );
}
$most = max( 1, ...array_values( $counts ?: [ 1 ] ) );

$bars = '';
foreach ( $slots as $slot ) {
	$n     = $counts[ $slot ] ?? 0;
	$value = $months ? $year . '-' . $slot : $slot;
	$on    = $value === $when;
	// Choosing the current one again steps back: a month to its year, a year to every year.
	$href  = Filters::url( [ Filters::WHEN => $on ? ( $months ? $year : '' ) : $value ] );
	$label = $months ? wp_date( 'M', (int) strtotime( '2000-' . $slot . '-01 12:00 UTC' ), new DateTimeZone( 'UTC' ) ) : $slot;
	$name  = $months ? Filters::when_label( $value ) : $slot;
	/* translators: 1: a year or month, 2: number of entries */
	$aria  = sprintf( _n( '%1$s, %2$s entry', '%1$s, %2$s entries', $n, 'nop-indieweb' ), $name, number_format_i18n( $n ) );
	$attrs = $on ? ' aria-current="true" class="is-current"' : ( 0 === $n ? ' aria-disabled="true" tabindex="-1" class="is-empty"' : '' );
	$bars .= sprintf(
		'<li><a href="%1$s" rel="nofollow" aria-label="%2$s"%3$s><span class="nop-year-strip__bar" style="--nop-share:%4$s" aria-hidden="true"></span><span class="nop-year-strip__label" aria-hidden="true">%5$s</span></a></li>',
		esc_url( $href ),
		esc_attr( $aria ),
		$attrs, // Fixed markup above.
		esc_attr( (string) round( $n / $most, 3 ) ),
		esc_html( $label )
	);
}

$today   = wp_date( 'm-d' );
$on_day  = '' !== $day;
$day_url = Filters::url( [ Filters::DAY => $on_day ? '' : $today ] );
$head    = '';
if ( $months ) {
	$head = sprintf(
		'<a class="nop-year-strip__back" rel="nofollow" href="%1$s">%2$s</a> <span class="nop-year-strip__year">%3$s</span>',
		esc_url( Filters::url( [ Filters::WHEN => '' ] ) ),
		esc_html__( 'All years', 'nop-indieweb' ),
		esc_html( $year )
	);
}
$head .= sprintf(
	'<a class="nop-year-strip__day" rel="nofollow" href="%1$s"%2$s>%3$s</a>',
	esc_url( $day_url ),
	$on_day ? ' aria-current="true"' : '',
	esc_html( $on_day ? Filters::day_label( $day ) : __( 'On this day', 'nop-indieweb' ) )
);

printf(
	'<nav %1$s><p class="nop-year-strip__head">%2$s</p><ol class="nop-year-strip__bars%3$s">%4$s</ol></nav>',
	get_block_wrapper_attributes( [ 'class' => 'nop-year-strip', 'aria-label' => $months ? sprintf( /* translators: %s: a year */ __( 'Months of %s', 'nop-indieweb' ), $year ) : __( 'Years', 'nop-indieweb' ) ] ), // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- core escapes the wrapper attributes.
	$head, // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped as built above.
	$months ? ' is-months' : '',
	$bars // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escaped as built above.
);
