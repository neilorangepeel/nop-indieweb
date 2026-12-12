<?php
declare( strict_types=1 );

namespace NOP\IndieWeb\Kind;

// Prevent direct file access.
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * The nop_from taxonomy: where a post was first posted (Twitter, Instagram, Swarm, Strava… or this site), so the
 * Logbook can filter by it (?from=twitter, through Wall_Filters) with the same Terms Query pills as the kinds.
 *
 * Never typed: an index of the post's own meta, which stays the source of truth. `nop_indieweb_platform` names
 * the platform for imports and Bridgy (PESOS) posts; where it is missing or `entries` (posted here, or through
 * Micropub with no outside source), `nop_indieweb_service` names the pulled-in services that set no platform
 * (Strava, Letterboxd, Health Auto Export); anything else is this site. Set whenever a post is saved or either
 * field changes; bin/assign-from.php fills in existing posts.
 */
class From_Taxonomy {

	const TAXONOMY = 'nop_from';

	/** Platforms that name the term themselves. */
	private const PLATFORMS = [ 'twitter', 'instagram', 'facebook', 'swarm', 'dribbble', 'tumblr', 'mastodon', 'bluesky', 'pixelfed' ];

	/** Services that set no platform, by the term they file under. */
	private const SERVICES = [
		'strava'             => 'strava',
		'letterboxd'         => 'letterboxd',
		'health-auto-export' => 'apple-health',
	];

	public function register(): void {
		add_action( 'init', [ $this, 'register_taxonomy' ] );
		add_action( 'save_post_post', [ $this, 'on_save' ], 20, 2 );
		// Services write the platform and service after the post exists.
		add_action( 'added_post_meta', [ $this, 'on_meta' ], 10, 3 );
		add_action( 'updated_post_meta', [ $this, 'on_meta' ], 10, 3 );
	}

	/** @return array<string, string> Every term's slug and name, in the order the Logbook lists them when counts tie. */
	public static function names(): array {
		return [
			'this-site'    => __( 'This site', 'nop-indieweb' ),
			'twitter'      => 'Twitter',
			'instagram'    => 'Instagram',
			'facebook'     => 'Facebook',
			'swarm'        => 'Swarm',
			'strava'       => 'Strava',
			'dribbble'     => 'Dribbble',
			'tumblr'       => 'Tumblr',
			'mastodon'     => 'Mastodon',
			'bluesky'      => 'Bluesky',
			'pixelfed'     => 'Pixelfed',
			'letterboxd'   => 'Letterboxd',
			'apple-health' => __( 'Apple Health', 'nop-indieweb' ),
		];
	}

	/** The term a post files under, from its platform and service. */
	public static function slug_for( string $platform, string $service ): string {
		if ( in_array( $platform, self::PLATFORMS, true ) ) {
			return $platform;
		}
		return self::SERVICES[ $service ] ?? 'this-site';
	}

	public function register_taxonomy(): void {
		register_taxonomy( self::TAXONOMY, 'post', [
			'label'              => __( 'From', 'nop-indieweb' ),
			'labels'             => [
				'name'          => __( 'From', 'nop-indieweb' ),
				'singular_name' => __( 'From', 'nop-indieweb' ),
			],
			// Public so core's Term Name links it (Wall_Filters turns the link into a filter); no screens, no archive URLs:
			// it is set from the post's meta, and filtered on the Logbook.
			'public'             => true,
			'publicly_queryable' => true,
			'hierarchical'       => false,
			'show_ui'            => false,
			'show_in_rest'       => true,
			'show_in_nav_menus'  => false,
			'show_tagcloud'      => false,
			'rewrite'            => false,
			'query_var'          => false,
		] );
	}

	public function on_save( int $post_id, \WP_Post $post ): void {
		if ( wp_is_post_revision( $post_id ) || wp_is_post_autosave( $post_id ) ) {
			return;
		}
		self::assign( $post_id );
	}

	/** @param int|string $meta_id Unused. */
	public function on_meta( $meta_id, int $post_id, string $meta_key ): void {
		if ( in_array( $meta_key, [ 'nop_indieweb_platform', 'nop_indieweb_service' ], true ) && 'post' === get_post_type( $post_id ) ) {
			self::assign( $post_id );
		}
	}

	/** Files the post under its one From term (replacing any other), creating the term the first time it is used. */
	public static function assign( int $post_id ): string {
		$slug = self::slug_for( (string) get_post_meta( $post_id, 'nop_indieweb_platform', true ), (string) get_post_meta( $post_id, 'nop_indieweb_service', true ) );
		if ( ! get_term_by( 'slug', $slug, self::TAXONOMY ) ) {
			wp_insert_term( self::names()[ $slug ], self::TAXONOMY, [ 'slug' => $slug ] );
		}
		$current = wp_get_object_terms( $post_id, self::TAXONOMY, [ 'fields' => 'slugs' ] );
		if ( [ $slug ] !== $current ) {
			wp_set_object_terms( $post_id, $slug, self::TAXONOMY );
		}
		return $slug;
	}
}
