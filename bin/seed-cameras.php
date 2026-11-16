<?php
/**
 * Seed the camera collection: one post per camera, kind `camera` (under Collection).
 *
 * Each camera gets its details as post meta and a placeholder product photo from
 * Wikimedia Commons as the featured image, credited in the image caption. Neil's own
 * photos replace the placeholders later.
 *
 * Safe to re-run: a camera whose post already exists (by slug) is skipped and never
 * overwritten, so edits made in the editor stay.
 *
 * Usage: studio wp eval-file wp-content/plugins/nop-indieweb/bin/seed-cameras.php
 */

if ( ! defined( 'WP_CLI' ) || ! WP_CLI ) {
	exit;
}

require_once ABSPATH . 'wp-admin/includes/media.php';
require_once ABSPATH . 'wp-admin/includes/file.php';
require_once ABSPATH . 'wp-admin/includes/image.php';

// make, model, type, format, mount, year, exif (exact EXIF camera string, '' for film),
// status (owned|had), acquired (YYYY-MM or ''), commons (file name, '' for none),
// credit (optional: overrides the Commons artist when it is messy), count (optional: how many).
$cameras = [
	[ 'make' => 'Canon', 'model' => 'EOS R5', 'type' => 'Mirrorless', 'format' => 'Full frame', 'mount' => 'Canon RF', 'year' => '2020', 'exif' => 'Canon EOS R5', 'status' => 'owned', 'acquired' => '2025-07', 'commons' => 'Canon EOS R5.jpg', 'count' => '2' ],
	[ 'make' => 'Canon', 'model' => 'EOS R', 'type' => 'Mirrorless', 'format' => 'Full frame', 'mount' => 'Canon RF', 'year' => '2018', 'exif' => 'Canon EOS R', 'status' => 'owned', 'acquired' => '2026-02', 'commons' => 'Canon EOS R.jpg', 'credit' => 'Tycho' ],
	[ 'make' => 'Canon', 'model' => 'EOS 70D', 'type' => 'DSLR', 'format' => 'APS-C', 'mount' => 'Canon EF/EF-S', 'year' => '2013', 'exif' => 'Canon EOS 70D', 'status' => 'owned', 'acquired' => '', 'commons' => 'Canon EOS 70D Front WithLens.jpg' ],
	[ 'make' => 'Canon', 'model' => 'EOS 550D', 'type' => 'DSLR', 'format' => 'APS-C', 'mount' => 'Canon EF/EF-S', 'year' => '2010', 'exif' => 'Canon EOS Kiss X4', 'status' => 'owned', 'acquired' => '2012-06', 'commons' => 'Canon EOS Kiss X4 (EOS 550D).JPG' ],
	[ 'make' => 'Canon', 'model' => 'EOS 600', 'type' => 'SLR', 'format' => '35mm film', 'mount' => 'Canon EF', 'year' => '1989', 'exif' => '', 'status' => 'owned', 'acquired' => '', 'commons' => 'Canon EOS 600.jpg' ],
	[ 'make' => 'Canon', 'model' => 'Canonet QL17 GIII', 'type' => 'Rangefinder', 'format' => '35mm film', 'mount' => 'Fixed (40mm f/1.7)', 'year' => '1972', 'exif' => '', 'status' => 'owned', 'acquired' => '', 'commons' => 'Canonet GIII QL17.jpg' ],
	[ 'make' => 'Canon', 'model' => 'Demi EE17', 'type' => 'Half-frame compact', 'format' => '35mm film, half frame', 'mount' => 'Fixed (30mm f/1.7)', 'year' => '1966', 'exif' => '', 'status' => 'owned', 'acquired' => '', 'commons' => 'Canon Demi EE 17.jpg', 'credit' => 'Jean-Jacques Milan' ],
	[ 'make' => 'Mamiya', 'model' => 'RB67 Pro SD', 'type' => 'Medium format SLR', 'format' => '120 film, 6×7', 'mount' => 'Mamiya RB67', 'year' => '1990', 'exif' => '', 'status' => 'owned', 'acquired' => '', 'commons' => 'Mamiya RB 67 ProSD.jpg' ],
	// No freely licensed photo of the Mini 99 on Commons yet: made without an image.
	[ 'make' => 'Fujifilm', 'model' => 'Instax Mini 99', 'type' => 'Instant', 'format' => 'Instax Mini', 'mount' => 'Fixed', 'year' => '2024', 'exif' => '', 'status' => 'owned', 'acquired' => '', 'commons' => '' ],
	// Phones: the EXIF model is the phone's name without "Apple".
	[ 'make' => 'Apple', 'model' => 'iPhone 15 Pro', 'type' => 'Phone', 'format' => 'Phone sensor', 'mount' => 'Fixed (three lenses)', 'year' => '2023', 'exif' => 'iPhone 15 Pro', 'status' => 'owned', 'acquired' => '2024-07', 'commons' => 'Apple iPhone 15 Pro.jpg' ],
	[ 'make' => 'Apple', 'model' => 'iPhone 14 Pro', 'type' => 'Phone', 'format' => 'Phone sensor', 'mount' => 'Fixed (three lenses)', 'year' => '2022', 'exif' => 'iPhone 14 Pro', 'status' => 'owned', 'acquired' => '2023-11', 'commons' => 'IPhone 14 Pro.jpg', 'credit' => 'iGeeksBlog' ],
	[ 'make' => 'Apple', 'model' => 'iPhone 12 mini', 'type' => 'Phone', 'format' => 'Phone sensor', 'mount' => 'Fixed (two lenses)', 'year' => '2020', 'exif' => 'iPhone 12 mini', 'status' => 'owned', 'acquired' => '', 'commons' => 'IPhone 12 mini.jpg' ],
	// No product photo of the plain iPhone 11 on Commons (only the 11 Pro).
	[ 'make' => 'Apple', 'model' => 'iPhone 11', 'type' => 'Phone', 'format' => 'Phone sensor', 'mount' => 'Fixed (two lenses)', 'year' => '2019', 'exif' => 'iPhone 11', 'status' => 'owned', 'acquired' => '', 'commons' => '' ],
	[ 'make' => 'Apple', 'model' => 'iPhone 7', 'type' => 'Phone', 'format' => 'Phone sensor', 'mount' => 'Fixed', 'year' => '2016', 'exif' => 'iPhone 7', 'status' => 'owned', 'acquired' => '2016-10', 'commons' => 'IPhone 7 - A1778 Rose Gold - Back (retouch) (white BG no shadow).jpg', 'credit' => 'MacRepairDundee.co.uk' ],
];

/**
 * A Commons file's 1600px image URL, artist, licence and page, or null.
 *
 * @return array{url:string,artist:string,licence:string,page:string}|null
 */
function nop_camera_commons( string $file ): ?array {
	$api      = add_query_arg(
		[
			'action'     => 'query',
			'prop'       => 'imageinfo',
			'iiprop'     => 'url|extmetadata',
			'iiurlwidth' => 1600,
			'format'     => 'json',
			'titles'     => 'File:' . $file,
		],
		'https://commons.wikimedia.org/w/api.php'
	);
	$response = wp_remote_get( $api, [ 'user-agent' => 'nop-indieweb camera seed (WordPress)', 'timeout' => 20 ] );
	if ( is_wp_error( $response ) ) {
		return null;
	}
	$pages = json_decode( wp_remote_retrieve_body( $response ), true )['query']['pages'] ?? [];
	$info  = reset( $pages )['imageinfo'][0] ?? null;
	if ( ! $info ) {
		return null;
	}
	$meta = $info['extmetadata'] ?? [];
	return [
		// The thumbnail is capped at the original's size, so a small original comes back as itself.
		'url'     => (string) ( $info['thumburl'] ?? $info['url'] ),
		'artist'  => trim( wp_strip_all_tags( (string) ( $meta['Artist']['value'] ?? '' ) ) ),
		'licence' => (string) ( $meta['LicenseShortName']['value'] ?? '' ),
		'page'    => (string) $info['descriptionurl'],
	];
}

/**
 * Fetches a camera's Commons photo, sets it as the featured image and credits it in the caption.
 *
 * @param array<string, string> $c     The camera.
 * @param int                   $id    Its post.
 * @param string                $title Its title.
 * @return string What happened, for the log.
 */
function nop_camera_image( array $c, int $id, string $title ): string {
	$img = nop_camera_commons( $c['commons'] );
	$att = $img ? media_sideload_image( $img['url'], $id, $title, 'id' ) : null;
	if ( $img && is_int( $att ) ) {
		$credit = $c['credit'] ?? $img['artist'];
		wp_update_post( [
			'ID'           => $att,
			'post_excerpt' => sprintf( 'Photo: %s, %s, <a href="%s">Wikimedia Commons</a>', esc_html( $credit ), esc_html( $img['licence'] ), esc_url( $img['page'] ) ),
		] );
		update_post_meta( $att, '_wp_attachment_image_alt', $title );
		set_post_thumbnail( $id, $att );
		return 'image #' . $att . ' (' . $credit . ', ' . $img['licence'] . ')';
	} else {
		return 'image FAILED: ' . ( is_wp_error( $att ) ? $att->get_error_message() : 'not found on Commons' );
	}
}

$created = 0;
$skipped = 0;

foreach ( $cameras as $c ) {
	$title = $c['make'] . ' ' . $c['model'];
	$slug  = sanitize_title( $title );

	$existing = get_page_by_path( $slug, OBJECT, 'post' );
	if ( $existing ) {
		// A camera whose photo failed last time gets another go.
		$note = $c['commons'] && ! has_post_thumbnail( $existing ) ? ' — ' . nop_camera_image( $c, $existing->ID, $title ) : '';
		WP_CLI::log( sprintf( '  skip    #%-5d %s%s', $existing->ID, $title, $note ) );
		++$skipped;
		continue;
	}

	$post = [
		'post_title'   => $title,
		'post_name'    => $slug,
		'post_status'  => 'publish',
		'post_content' => '',
		'meta_input'   => [
			'nop_indieweb_camera_make'         => $c['make'],
			'nop_indieweb_camera_model'        => $c['model'],
			'nop_indieweb_camera_type'         => $c['type'],
			'nop_indieweb_camera_format'       => $c['format'],
			'nop_indieweb_camera_mount'        => $c['mount'],
			'nop_indieweb_camera_year'         => $c['year'],
			'nop_indieweb_camera_exif_model'   => $c['exif'],
			'nop_indieweb_collection_status'   => $c['status'],
			'nop_indieweb_collection_acquired' => $c['acquired'],
			'nop_indieweb_collection_count'    => $c['count'] ?? '',
		],
	];
	// The post date is when the camera arrived, where that is known.
	if ( $c['acquired'] ) {
		$post['post_date'] = $c['acquired'] . '-01 12:00:00';
	}

	$id = wp_insert_post( $post, true );
	if ( is_wp_error( $id ) ) {
		WP_CLI::warning( $title . ': ' . $id->get_error_message() );
		continue;
	}
	// The single write path for kind: the term (the meta mirror and the camera term follow from it).
	wp_set_object_terms( $id, 'camera', 'nop_kind' );

	$note = $c['commons'] ? nop_camera_image( $c, (int) $id, $title ) : 'no image';

	WP_CLI::log( sprintf( '  create  #%-5d %s — %s', $id, $title, $note ) );
	++$created;
}

WP_CLI::success( sprintf( '%d created, %d skipped.', $created, $skipped ) );
