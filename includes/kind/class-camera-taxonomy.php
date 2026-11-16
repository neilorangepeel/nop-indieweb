<?php
declare( strict_types=1 );

namespace NOP\IndieWeb\Kind;

// Prevent direct file access.
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * The nop_camera taxonomy: which camera took a post's photos, so photos can be
 * browsed by camera at /camera/{slug}/.
 *
 * One term per camera post (kind `camera`), kept in step with it: same slug, same
 * name, created or renamed whenever the camera post is saved. Posts get their
 * terms from the camera name WordPress reads into each photo's `image_meta`,
 * matched against each camera post's `nop_indieweb_camera_exif_model`. Terms are
 * only ever added, never removed, so a film camera ticked by hand in the editor
 * (film scans carry no camera EXIF) stays.
 */
class Camera_Taxonomy {

	const TAXONOMY = 'nop_camera';

	public function register(): void {
		add_action( 'init', [ $this, 'register_taxonomy' ] );
		add_action( 'save_post_post', [ $this, 'on_save' ], 20, 2 );
		// Services write photo ids and the featured image after the post exists.
		add_action( 'added_post_meta', [ $this, 'on_meta' ], 10, 3 );
		add_action( 'updated_post_meta', [ $this, 'on_meta' ], 10, 3 );
		// The editor and scripts set the kind after the post is saved.
		add_action( 'set_object_terms', [ $this, 'on_kind' ], 10, 4 );
		add_filter( 'query_loop_block_query_vars', [ $this, 'photos_query' ], 10, 2 );
	}

	/**
	 * A Query Loop whose query carries `"nopCamera":true` lists the posts taken with
	 * the camera on screen (a camera post's page): a theme places it, this fills it.
	 *
	 * @param array<string, mixed> $query Query vars.
	 * @param \WP_Block           $block The Post Template block.
	 * @return array<string, mixed>
	 */
	public function photos_query( array $query, \WP_Block $block ): array {
		if ( empty( $block->context['query']['nopCamera'] ) ) {
			return $query;
		}
		$camera = get_queried_object();
		$slug   = $camera instanceof \WP_Post ? $camera->post_name : '';
		$query['tax_query']           = [ [ 'taxonomy' => self::TAXONOMY, 'field' => 'slug', 'terms' => $slug ?: '-' ] ];
		$query['post__not_in']        = $camera instanceof \WP_Post ? [ $camera->ID ] : [];
		$query['ignore_sticky_posts'] = true;
		return $query;
	}

	/**
	 * @param int      $object_id Post id.
	 * @param string[] $terms     Unused.
	 * @param int[]    $tt_ids    Unused.
	 * @param string   $taxonomy  Taxonomy being set.
	 */
	public function on_kind( int $object_id, $terms, $tt_ids, string $taxonomy ): void {
		$post = get_post( $object_id );
		if ( Kind_Taxonomy::TAXONOMY === $taxonomy && $post instanceof \WP_Post && has_term( 'camera', Kind_Taxonomy::TAXONOMY, $post ) ) {
			self::sync_camera_term( $post );
		}
	}

	public function register_taxonomy(): void {
		register_taxonomy( self::TAXONOMY, 'post', [
			'label'             => __( 'Camera', 'nop-indieweb' ),
			'labels'            => [
				'name'          => __( 'Cameras', 'nop-indieweb' ),
				'singular_name' => __( 'Camera', 'nop-indieweb' ),
				'all_items'     => __( 'All Cameras', 'nop-indieweb' ),
				'edit_item'     => __( 'Edit Camera', 'nop-indieweb' ),
				'not_found'     => __( 'No cameras found.', 'nop-indieweb' ),
				'no_terms'      => __( 'No cameras', 'nop-indieweb' ),
				'back_to_items' => __( '← Go to Cameras', 'nop-indieweb' ),
			],
			// Hierarchical only for the editor's checkbox list: the cameras are picked, not typed.
			'hierarchical'      => true,
			'show_in_rest'      => true,
			'show_ui'           => true,
			'show_admin_column' => false,
			'show_in_nav_menus' => false,
			'rewrite'           => [ 'slug' => 'camera', 'with_front' => false ],
			'query_var'         => true,
		] );
	}

	/**
	 * On saving a post: a camera post keeps its term in step; any other post
	 * gets the cameras its photos were taken with.
	 */
	public function on_save( int $post_id, \WP_Post $post ): void {
		if ( wp_is_post_revision( $post_id ) || wp_is_post_autosave( $post_id ) ) {
			return;
		}
		if ( 'camera' === get_post_meta( $post_id, 'nop_indieweb_post_kind', true ) || has_term( 'camera', Kind_Taxonomy::TAXONOMY, $post ) ) {
			self::sync_camera_term( $post );
			return;
		}
		self::assign( $post_id );
	}

	/** @param int|string $meta_id Unused. */
	public function on_meta( $meta_id, int $post_id, string $meta_key ): void {
		if ( in_array( $meta_key, [ 'nop_indieweb_photo_ids', '_thumbnail_id' ], true ) && 'post' === get_post_type( $post_id ) ) {
			self::assign( $post_id );
		}
	}

	/** The camera post's term: created, or renamed to match, by slug. */
	public static function sync_camera_term( \WP_Post $post ): void {
		if ( 'publish' !== $post->post_status || '' === $post->post_name ) {
			return;
		}
		$term = get_term_by( 'slug', $post->post_name, self::TAXONOMY );
		if ( ! $term instanceof \WP_Term ) {
			wp_insert_term( $post->post_title, self::TAXONOMY, [ 'slug' => $post->post_name ] );
		} elseif ( $term->name !== $post->post_title ) {
			wp_update_term( $term->term_id, self::TAXONOMY, [ 'name' => $post->post_title ] );
		}
		delete_transient( 'nop_camera_models' );
	}

	/**
	 * Adds the cameras a post's photos were taken with. Returns the slugs added.
	 *
	 * @return string[]
	 */
	public static function assign( int $post_id, bool $dry_run = false ): array {
		if ( 'camera' === get_post_meta( $post_id, 'nop_indieweb_post_kind', true ) ) {
			return [];
		}
		$models = self::models();
		$slugs  = [];
		foreach ( self::photo_ids( $post_id ) as $id ) {
			$meta  = wp_get_attachment_metadata( $id );
			$model = self::normalise( (string) ( is_array( $meta ) ? ( $meta['image_meta']['camera'] ?? '' ) : '' ) );
			if ( '' !== $model && isset( $models[ $model ] ) ) {
				$slugs[] = $models[ $model ];
			}
		}
		$current = wp_get_object_terms( $post_id, self::TAXONOMY, [ 'fields' => 'slugs' ] );
		$new     = array_values( array_diff( array_unique( $slugs ), is_array( $current ) ? $current : [] ) );
		if ( $new && ! $dry_run ) {
			wp_set_object_terms( $post_id, $new, self::TAXONOMY, true );
		}
		return $new;
	}

	/**
	 * A post's photos: its photo list, its featured image and any Image blocks.
	 *
	 * @return int[]
	 */
	public static function photo_ids( int $post_id ): array {
		$ids   = array_map( 'absint', (array) get_post_meta( $post_id, 'nop_indieweb_photo_ids', true ) );
		$ids[] = (int) get_post_thumbnail_id( $post_id );
		if ( preg_match_all( '/wp-image-(\d+)/', (string) get_post_field( 'post_content', $post_id ), $m ) ) {
			$ids = array_merge( $ids, array_map( 'absint', $m[1] ) );
		}
		return array_values( array_unique( array_filter( $ids ) ) );
	}

	/**
	 * EXIF model (normalised) => camera term slug, from every camera post.
	 *
	 * @return array<string, string>
	 */
	public static function models(): array {
		$map = get_transient( 'nop_camera_models' );
		if ( is_array( $map ) ) {
			return $map;
		}
		$map   = [];
		$posts = get_posts( [
			'post_type'      => 'post',
			'posts_per_page' => 200,
			'no_found_rows'  => true,
			'tax_query'      => [ [ 'taxonomy' => Kind_Taxonomy::TAXONOMY, 'field' => 'slug', 'terms' => 'camera' ] ],
		] );
		foreach ( $posts as $camera ) {
			$model = self::normalise( (string) get_post_meta( $camera->ID, 'nop_indieweb_camera_exif_model', true ) );
			if ( '' !== $model ) {
				$map[ $model ] = $camera->post_name;
			}
		}
		set_transient( 'nop_camera_models', $map, DAY_IN_SECONDS );
		return $map;
	}

	/** "Apple iPhone 15 Pro", "iPhone 15 Pro" and "IPHONE 15 PRO" all become "iphone 15 pro". */
	public static function normalise( string $model ): string {
		$model = strtolower( trim( preg_replace( '/\s+/', ' ', $model ) ?? '' ) );
		return (string) preg_replace( '/^(apple|canon|fujifilm|nikon corporation|nikon|sony|leica camera ag|olympus corporation|panasonic) (?=.)/', '', $model );
	}
}
