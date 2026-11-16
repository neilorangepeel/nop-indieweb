<?php
/**
 * Backfill the Camera taxonomy: make sure every camera post has its term, then tag
 * every post whose photos carry a matching camera in their EXIF.
 *
 * Dry run unless given `apply`. Only ever adds terms; safe to re-run.
 *
 * Usage: studio wp eval-file wp-content/plugins/nop-indieweb/bin/assign-cameras.php [apply]
 */

declare( strict_types=1 );

use NOP\IndieWeb\Kind\Camera_Taxonomy;

if ( ! defined( 'WP_CLI' ) || ! WP_CLI ) {
	exit;
}

$apply = in_array( 'apply', $args ?? [], true );
WP_CLI::log( $apply ? 'APPLYING.' : 'Dry run (add `apply` to write).' );

// 1. A term for every camera post.
$cameras = get_posts( [
	'post_type'      => 'post',
	'posts_per_page' => 200,
	'tax_query'      => [ [ 'taxonomy' => 'nop_kind', 'field' => 'slug', 'terms' => 'camera' ] ],
] );
foreach ( $cameras as $camera ) {
	if ( ! term_exists( $camera->post_name, Camera_Taxonomy::TAXONOMY ) ) {
		WP_CLI::log( '  term    ' . $camera->post_title );
		if ( $apply ) {
			Camera_Taxonomy::sync_camera_term( $camera );
		}
	}
}
delete_transient( 'nop_camera_models' );
$models = Camera_Taxonomy::models();
WP_CLI::log( sprintf( '%d cameras with an EXIF model to match.', count( $models ) ) );

// 2. Tag posts from their photos' EXIF, 500 at a time.
$tagged = [];
$page   = 1;
do {
	$ids = get_posts( [
		'post_type'      => 'post',
		'post_status'    => 'any',
		'posts_per_page' => 500,
		'paged'          => $page++,
		'fields'         => 'ids',
		'orderby'        => 'ID',
		'order'          => 'ASC',
	] );
	foreach ( $ids as $id ) {
		foreach ( Camera_Taxonomy::assign( (int) $id, ! $apply ) as $slug ) {
			$tagged[ $slug ] = ( $tagged[ $slug ] ?? 0 ) + 1;
			WP_CLI::log( sprintf( '  tag     #%-6d %s', $id, $slug ) );
		}
	}
} while ( $ids );

foreach ( $tagged as $slug => $n ) {
	WP_CLI::log( sprintf( '%-28s %d posts', $slug, $n ) );
}
WP_CLI::success( sprintf( '%d posts %s.', array_sum( $tagged ), $apply ? 'tagged' : 'would be tagged' ) );
