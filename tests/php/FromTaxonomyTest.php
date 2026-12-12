<?php
declare( strict_types=1 );

use NOP\IndieWeb\Kind\From_Taxonomy;
use PHPUnit\Framework\TestCase;

require_once __DIR__ . '/../../includes/kind/class-from-taxonomy.php';

final class FromTaxonomyTest extends TestCase {

	public function test_a_known_platform_names_itself(): void {
		$this->assertSame( 'twitter', From_Taxonomy::slug_for( 'twitter', 'twitter-archive' ) );
		$this->assertSame( 'swarm', From_Taxonomy::slug_for( 'swarm', 'swarm' ) );
		$this->assertSame( 'bluesky', From_Taxonomy::slug_for( 'bluesky', 'entries' ) );
	}

	public function test_services_without_a_platform(): void {
		$this->assertSame( 'strava', From_Taxonomy::slug_for( '', 'strava' ) );
		$this->assertSame( 'letterboxd', From_Taxonomy::slug_for( '', 'letterboxd' ) );
		$this->assertSame( 'apple-health', From_Taxonomy::slug_for( '', 'health-auto-export' ) );
	}

	public function test_everything_else_is_this_site(): void {
		$this->assertSame( 'this-site', From_Taxonomy::slug_for( 'entries', 'entries' ) );
		$this->assertSame( 'this-site', From_Taxonomy::slug_for( '', '' ) );
		$this->assertSame( 'this-site', From_Taxonomy::slug_for( '', 'bookmark' ) );
		$this->assertSame( 'this-site', From_Taxonomy::slug_for( 'somewhere-new', '' ) );
	}
}
