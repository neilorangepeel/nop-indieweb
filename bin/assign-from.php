<?php
// CLI-only — refuse to run if reached over HTTP.
if ( ! defined( 'WP_CLI' ) || ! WP_CLI ) {
	exit( 'This file may only be executed via WP-CLI.' );
}
/**
 * Backfill the From taxonomy (nop_from): file every post under where it was first posted, from its
 * nop_indieweb_platform and nop_indieweb_service (see Kind\From_Taxonomy). New and edited posts get it on save.
 *
 *   wp eval-file wp-content/plugins/nop-indieweb/bin/assign-from.php          # dry run: counts only
 *   wp eval-file wp-content/plugins/nop-indieweb/bin/assign-from.php apply    # set the terms
 *
 * Only the From term changes; post content and meta are never touched. Idempotent: a second run changes nothing.
 * Afterwards: `wp transient delete --all` to refresh the Logbook's counts.
 */

use NOP\IndieWeb\Kind\From_Taxonomy;

$apply = in_array( 'apply', (array) ( $args ?? [] ), true );
WP_CLI::line( $apply ? 'APPLYING changes.' : 'DRY RUN: nothing is changed. Add "apply" to set the terms.' );

$by      = [];
$changed = 0;
$ids     = get_posts( [ 'post_type' => 'post', 'post_status' => 'any', 'numberposts' => -1, 'fields' => 'ids', 'suppress_filters' => true ] );
foreach ( $ids as $i => $post_id ) {
	$slug        = From_Taxonomy::slug_for( (string) get_post_meta( $post_id, 'nop_indieweb_platform', true ), (string) get_post_meta( $post_id, 'nop_indieweb_service', true ) );
	$by[ $slug ] = ( $by[ $slug ] ?? 0 ) + 1;
	if ( [ $slug ] === wp_get_object_terms( $post_id, From_Taxonomy::TAXONOMY, [ 'fields' => 'slugs' ] ) ) {
		continue;
	}
	$changed++;
	if ( $apply ) {
		From_Taxonomy::assign( $post_id );
	}
	if ( 0 === $i % 1000 ) {
		wp_cache_flush_runtime();
	}
}

arsort( $by );
foreach ( $by as $slug => $n ) {
	WP_CLI::line( sprintf( '  %-14s %6d', From_Taxonomy::names()[ $slug ] ?? $slug, $n ) );
}
WP_CLI::success( sprintf( '%d posts, %d %s.', count( $ids ), $changed, $apply ? 'filed' : 'to file' ) );
