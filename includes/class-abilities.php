<?php
/**
 * Abilities: what an agent (Claude, through the Abilities API and an MCP adapter) may do with the Logbook.
 *
 * One ability, nop-indieweb/draft-entry: an entry written as Micropub properties goes through the same
 * services as a post from the phone, so it gets its kind, cite and meta the same way. It is only ever a
 * draft: nothing is published or syndicated until Neil publishes it himself.
 *
 * @package NOP_IndieWeb
 */

declare( strict_types=1 );

namespace NOP\IndieWeb;

use NOP\IndieWeb\Kind\Kind_Taxonomy;
use NOP\IndieWeb\Services\Service_Base;

final class Abilities {

	/** URL properties an entry can respond to, as in Micropub. */
	private const RESPONSES = [ 'bookmark-of', 'like-of', 'in-reply-to', 'repost-of' ];

	/** @param array<mixed> $services The Micropub services, in the order they are tried (filterable, so checked as used). */
	public function __construct( private array $services ) {}

	public function register(): void {
		add_action( 'wp_abilities_api_init', [ $this, 'register_abilities' ] );
	}

	public function register_abilities(): void {
		$url = [ 'type' => 'string', 'format' => 'uri' ];
		wp_register_ability(
			'nop-indieweb/draft-entry',
			[
				'label'               => __( 'Draft a Logbook entry', 'nop-indieweb' ),
				'description'         => __( 'Saves a draft entry on the site, written as Micropub properties: content alone is a note; a name makes it an article; bookmark-of, like-of, in-reply-to or repost-of make it a bookmark, like, reply or repost of that address. Always a draft: nothing is published or posted elsewhere until the author publishes it. Returns the draft and its edit link.', 'nop-indieweb' ),
				'category'            => 'content',
				'input_schema'        => [
					'type'                 => 'object',
					'properties'           => [
						'content'     => [ 'type' => 'string', 'description' => __( 'The text of the entry.', 'nop-indieweb' ) ],
						'name'        => [ 'type' => 'string', 'description' => __( 'A title. Only articles have one.', 'nop-indieweb' ) ],
						'bookmark-of' => $url,
						'like-of'     => $url,
						'in-reply-to' => $url,
						'repost-of'   => $url,
						'category'    => [ 'type' => 'array', 'items' => [ 'type' => 'string' ], 'description' => __( 'Tags.', 'nop-indieweb' ) ],
					],
					'additionalProperties' => false,
				],
				'output_schema'       => [
					'type'       => 'object',
					'properties' => [
						'id'       => [ 'type' => 'integer' ],
						'kind'     => [ 'type' => 'string' ],
						'status'   => [ 'type' => 'string' ],
						'edit_url' => [ 'type' => 'string' ],
					],
				],
				'execute_callback'    => [ $this, 'draft_entry' ],
				// WordPress 7.2 checks the capability itself; the callback keeps 7.1 safe too.
				'required_capabilities' => [ 'edit_posts' ],
				'permission_callback' => static fn() => current_user_can( 'edit_posts' ),
				'meta'                => [
					'annotations'  => [ 'readonly' => false, 'destructive' => false, 'idempotent' => false ],
					'show_in_rest' => true,
				],
			]
		);
	}

	/**
	 * @param array<string, mixed> $input
	 * @return array<string, mixed>|\WP_Error
	 */
	public function draft_entry( $input = [] ) {
		$input      = (array) $input;
		$properties = [ 'post-status' => [ 'draft' ] ];
		foreach ( [ 'content', 'name' ] as $key ) {
			if ( '' !== trim( (string) ( $input[ $key ] ?? '' ) ) ) {
				$properties[ $key ] = [ (string) $input[ $key ] ];
			}
		}
		foreach ( self::RESPONSES as $key ) {
			if ( '' !== (string) ( $input[ $key ] ?? '' ) ) {
				$properties[ $key ] = [ esc_url_raw( (string) $input[ $key ] ) ];
			}
		}
		if ( ! empty( $input['category'] ) ) {
			$properties['category'] = array_values( array_map( 'sanitize_text_field', (array) $input['category'] ) );
		}
		if ( 1 === count( $properties ) ) {
			return new \WP_Error( 'nop_indieweb_empty_entry', __( 'An entry needs some content or an address to respond to.', 'nop-indieweb' ) );
		}

		$payload = [ 'type' => [ 'h-entry' ], 'properties' => $properties ];
		foreach ( $this->services as $service ) {
			if ( $service instanceof Service_Base && $service->is_enabled() && $service->can_handle( $payload ) ) {
				$post_id = $service->handle( $payload, get_current_user_id() );
				if ( is_wp_error( $post_id ) ) {
					return $post_id;
				}
				$kinds = wp_get_object_terms( $post_id, Kind_Taxonomy::TAXONOMY, [ 'fields' => 'slugs' ] );
				return [
					'id'       => $post_id,
					'kind'     => is_array( $kinds ) ? (string) ( $kinds[0] ?? '' ) : '',
					'status'   => (string) get_post_status( $post_id ),
					'edit_url' => (string) get_edit_post_link( $post_id, 'raw' ),
				];
			}
		}
		return new \WP_Error( 'nop_indieweb_no_service', __( 'No kind of entry takes these properties.', 'nop-indieweb' ) );
	}
}
