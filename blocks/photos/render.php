<?php
/**
 * Photos: the post's photos (nop_indieweb_photo_ids; else the first Video block in the post, playing in place; else the
 * featured image), one at a time, filling the block's height (layout strip), all of them composed as a grid (layout
 * grid), or all of them one under another, each whole at its own shape (layout stack); with the map attribute, the
 * post's map after them.
 * They are a core Gallery of core Image blocks with Expand on click, so the full-size view is WordPress's own lightbox,
 * stepping through the gallery. This block adds only the strip: several photos get previous and next, a count ("2 / 3"),
 * and swiping (a scroll-snap strip). The first photo's shape is published as --nop-photos-ratio, so a theme can size the
 * column to it.
 *
 * @package NOP_IndieWeb
 *
 * @var array<string, mixed> $attributes
 * @var \WP_Block            $block
 */

declare( strict_types=1 );

// Prevent direct file access.
if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

$post_id = (int) ( $block->context['postId'] ?? get_the_ID() );
$ids     = $post_id ? array_values( array_filter( array_map( 'absint', (array) get_post_meta( $post_id, 'nop_indieweb_photo_ids', true ) ), 'wp_attachment_is_image' ) ) : [];
// No photos but a video in the post (a story): the video is the media, at its poster's shape, playing in place.
if ( ! $ids && $post_id ) {
	foreach ( parse_blocks( (string) get_post_field( 'post_content', $post_id ) ) as $parsed ) {
		if ( 'core/video' !== $parsed['blockName'] ) {
			continue;
		}
		$poster = wp_get_attachment_metadata( (int) get_post_thumbnail_id( $post_id ) );
		$shape  = ! empty( $poster['width'] ) && ! empty( $poster['height'] ) ? $poster['width'] . ' / ' . $poster['height'] : '9 / 16';
		$video  = get_block_wrapper_attributes( [
			'class'                                 => 'nop-photos has-video',
			'style'                                 => '--nop-photos-ratio:' . $shape,
			'data-wp-interactive'                   => 'nop-indieweb/photos',
			// Its own key, so stepping to the next story (the router swapping the entry in place) makes a new player
			// that starts, rather than reusing this one with another video in it.
			'data-wp-key'                           => 'nop-photos-video-' . $post_id,
			'data-wp-context'                       => wp_json_encode( [
				'playing'  => false,
				'muted'    => true,
				'held'     => false,
				'play'     => __( 'Play video', 'nop-indieweb' ),
				'pause'    => __( 'Pause video', 'nop-indieweb' ),
				'soundOn'  => __( 'Turn sound on', 'nop-indieweb' ),
				'soundOff' => __( 'Turn sound off', 'nop-indieweb' ),
				/* translators: 1: seconds played, 2: the video's length in seconds */
				'position' => __( '%1$s of %2$s seconds', 'nop-indieweb' ),
			] ),
			'data-wp-class--is-playing'             => 'context.playing',
			'data-wp-class--is-muted'               => 'context.muted',
			'data-wp-class--is-held'                => 'context.held',
			'data-wp-init'                          => 'callbacks.start',
			'data-wp-on-document--keydown'          => 'actions.key',
			'data-wp-on-document--visibilitychange' => 'actions.visibility',
		] );
		// The video plays in place without the browser's own bar (it would sit under whatever a theme lays over the
		// picture). It starts by itself, muted and looping, as a story does (with sound once the reader has turned it
		// on: the choice lasts the visit); with reduced motion it waits for Play. Its own controls: a tap or click
		// pauses and plays, a press held pauses for as long as it is held (the class is-held lets a theme clear the
		// picture meanwhile), a line across the top shows the time and seeks, and a button turns the sound on and
		// off. In the entry overlay the keys do too: K or Space, M, J and L.
		$player = new WP_HTML_Tag_Processor( render_block( $parsed ) );
		if ( $player->next_tag( [ 'tag_name' => 'video' ] ) ) {
			$player->remove_attribute( 'controls' );
			$player->remove_attribute( 'autoplay' );
			$player->set_attribute( 'playsinline', true );
			$player->set_attribute( 'muted', true );
			$player->set_attribute( 'loop', true );
			$player->set_attribute( 'data-wp-on--click', 'actions.tap' );
			$player->set_attribute( 'data-wp-on--pointerdown', 'actions.press' );
			$player->set_attribute( 'data-wp-on--pointerup', 'actions.release' );
			$player->set_attribute( 'data-wp-on--pointercancel', 'actions.release' );
			$player->set_attribute( 'data-wp-on--pointerleave', 'actions.release' );
			$player->set_attribute( 'data-wp-on--contextmenu', 'actions.noMenu' );
			$player->set_attribute( 'data-wp-on--play', 'actions.played' );
			$player->set_attribute( 'data-wp-on--pause', 'actions.paused' );
			$player->set_attribute( 'data-wp-on--volumechange', 'actions.heard' );
		}
		$button = '<button type="button" class="nop-photos__play" data-wp-on--click="actions.toggle" data-wp-bind--aria-label="state.playLabel" aria-label="' . esc_attr__( 'Play video', 'nop-indieweb' ) . '"></button>'
			. '<button type="button" class="nop-photos__sound" data-wp-on--click="actions.sound" data-wp-bind--aria-label="state.soundLabel" aria-label="' . esc_attr__( 'Turn sound on', 'nop-indieweb' ) . '"></button>'
			. '<input type="range" class="nop-photos__progress" min="0" max="1000" step="1" value="0" aria-label="' . esc_attr__( 'Seek', 'nop-indieweb' ) . '" data-wp-on--input="actions.seek">';
		// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- attributes from get_block_wrapper_attributes(), the video rendered by core, the controls escaped above.
		echo '<div ' . $video . '>' . $player->get_updated_html() . $button . '</div>';
		return;
	}
}
if ( ! $ids && $post_id && has_post_thumbnail( $post_id ) ) {
	$ids = [ (int) get_post_thumbnail_id( $post_id ) ];
}
if ( ! $ids ) {
	return;
}

// The post's map as the last slide (attribute map: checkin-map or exercise-map), when the post has one: the map stops
// competing with the words for room, and is shown at the photos' size. Its licence line is printed into the image too
// small to read, so the slide carries the credit as text.
$map_slide = '';
if ( in_array( $attributes['map'] ?? '', [ 'checkin-map', 'exercise-map' ], true ) ) {
	$duotone = sanitize_key( (string) ( $attributes['mapDuotone'] ?? '' ) );
	$parsed  = parse_blocks( '<!-- wp:nop-indieweb/' . $attributes['map'] . ( $duotone ? ' {"style":{"color":{"duotone":"var:preset|duotone|' . $duotone . '"}}}' : '' ) . ' /-->' )[0];
	$map     = ( new WP_Block( $parsed, [ 'postId' => $post_id, 'postType' => get_post_type( $post_id ) ] ) )->render();
	if ( '' !== trim( $map ) ) {
		$map_slide = '<figure class="wp-block-image nop-photos__map">' . $map
			. '<p class="nop-photos__credit">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noopener noreferrer">OpenMapTiles</a> · <a href="https://www.geoapify.com/" target="_blank" rel="noopener noreferrer">Geoapify</a></p></figure>';
	}
}

$n     = count( $ids ) + ( '' !== $map_slide ? 1 : 0 );
$meta  = wp_get_attachment_metadata( $ids[0] );
$ratio = ! empty( $meta['width'] ) && ! empty( $meta['height'] ) ? $meta['width'] . ' / ' . $meta['height'] : '4 / 3';
// A fixed shape (an album's square cover), cropping the photos to it.
if ( preg_match( '#^\d+(\.\d+)?( ?/ ?\d+(\.\d+)?)?$#', (string) ( $attributes['ratio'] ?? '' ) ) ) {
	$ratio = (string) $attributes['ratio'];
}

// Layout grid (the post's own page): every photo, composed by how many there are (one large, the rest beside it), up to
// seven tiles (six and the map); past that the last tile says "+3" and the rest wait in the lightbox, which steps
// through them all.
$grid    = 'grid' === ( $attributes['layout'] ?? 'strip' );
$visible = $grid ? ( '' !== $map_slide ? 6 : 7 ) : PHP_INT_MAX;
$more    = max( 0, count( $ids ) - $visible );

// The gallery as block markup, rendered as blocks, so core adds the lightbox (with the gallery's navigation) itself.
$images = '';
foreach ( $ids as $i => $id ) {
	$src     = (string) wp_get_attachment_image_url( $id, 'large' );
	$alt     = (string) get_post_meta( $id, '_wp_attachment_image_alt', true );
	$class   = $i >= $visible ? 'nop-photos__hidden' : ( $more && $i === $visible - 1 ? 'nop-photos__more' : '' );
	$images .= '<!-- wp:image {"id":' . $id . ',"sizeSlug":"large","linkDestination":"none","scale":"cover","lightbox":{"enabled":true}' . ( $class ? ',"className":"' . $class . '"' : '' ) . '} -->'
		. '<figure class="wp-block-image size-large' . ( $class ? ' ' . $class : '' ) . '"><img src="' . esc_url( $src ) . '" alt="' . esc_attr( $alt ) . '" class="wp-image-' . $id . '" style="object-fit:cover"/></figure>'
		. '<!-- /wp:image -->';
}
$gallery = render_block(
	parse_blocks(
		'<!-- wp:gallery {"linkTo":"none","className":"nop-photos__track"} -->'
		. '<figure class="wp-block-gallery has-nested-images columns-default is-cropped nop-photos__track">' . $images . '</figure>'
		. '<!-- /wp:gallery -->'
	)[0]
);
// The strip follows its scroll, for the count and the arrows' ends. Core makes the gallery a core/gallery region, so the
// directive names this block's store.
if ( '' !== $map_slide ) {
	$at      = (int) strrpos( $gallery, '</figure>' );
	$gallery = substr( $gallery, 0, $at ) . $map_slide . substr( $gallery, $at );
}
// Layout stack (a theme's page for the post): every photo whole, one under another, the map last; is-one when there is
// only the one picture, so a theme can hold it in view.
if ( 'stack' === ( $attributes['layout'] ?? 'strip' ) ) {
	$wrapper = get_block_wrapper_attributes( [
		'class' => 'nop-photos is-stack' . ( 1 === $n ? ' is-one' : '' ),
		'style' => '--nop-photos-ratio:' . $ratio,
	] );
	// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- attributes from get_block_wrapper_attributes(), the gallery rendered by core, every string escaped above.
	echo '<div ' . $wrapper . '>' . $gallery . '</div>';
	return;
}

if ( $grid ) {
	$tiles   = min( count( $ids ), $visible ) + ( '' !== $map_slide ? 1 : 0 );
	$wrapper = get_block_wrapper_attributes( [
		'class' => 'nop-photos is-grid is-tiles-' . min( 4, $tiles ),
		'style' => '--nop-photos-ratio:' . $ratio . ( $more ? ';--nop-photos-more:"+' . $more . '"' : '' ),
	] );
	// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- attributes from get_block_wrapper_attributes(), the gallery rendered by core, every string escaped above.
	echo '<div ' . $wrapper . '>' . $gallery . '</div>';
	return;
}

$strip = new WP_HTML_Tag_Processor( $gallery );
if ( $strip->next_tag( [ 'class_name' => 'nop-photos__track' ] ) ) {
	$strip->set_attribute( 'data-wp-on--scroll', 'nop-indieweb/photos::actions.follow' );
	$gallery = $strip->get_updated_html();
}

$steps = '';
if ( $n > 1 ) {
	$steps = '<button type="button" class="nop-photos__step nop-photos__previous" data-wp-on--click="actions.previous" data-wp-bind--disabled="state.isFirst" aria-label="' . esc_attr__( 'Previous photo', 'nop-indieweb' ) . '"></button>'
		. '<button type="button" class="nop-photos__step nop-photos__next" data-wp-on--click="actions.next" data-wp-bind--disabled="state.isLast" aria-label="' . esc_attr__( 'Next photo', 'nop-indieweb' ) . '"></button>'
		. '<span class="nop-photos__count" aria-hidden="true" data-wp-text="state.countLabel">1 / ' . $n . '</span>';
}

$wrapper = get_block_wrapper_attributes( [
	'class'                => 'nop-photos' . ( $n > 1 ? ' has-several' : '' ),
	'style'                => '--nop-photos-ratio:' . $ratio,
	'data-wp-interactive'  => 'nop-indieweb/photos',
	'data-wp-context'      => wp_json_encode( [ 'at' => 0, 'count' => $n ] ),
	'role'                 => 'group',
	'aria-roledescription' => __( 'carousel', 'nop-indieweb' ),
	'aria-label'           => __( 'Photos', 'nop-indieweb' ),
] );

// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- attributes from get_block_wrapper_attributes(), the gallery rendered by core, every string escaped above.
echo '<div ' . $wrapper . '>' . $gallery . $steps . '</div>';
