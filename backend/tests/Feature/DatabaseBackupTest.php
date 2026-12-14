<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\User;
use App\Services\Backup\DatabaseExport;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * The admins' "download the database" button: a fresh SQL dump of the whole database, sent to the
 * browser as budget_tracker.sql. Nobody else may touch it.
 */
class DatabaseBackupTest extends TestCase
{
    use RefreshDatabase;

    private string $dump;

    protected function setUp(): void
    {
        parent::setUp();

        // A stand-in for what mysqldump writes (tests don't run a real dump)
        $this->dump = storage_path('app/backups/budget_tracker_testing_2026-12-14_10-30-00.sql');
        File::ensureDirectoryExists(dirname($this->dump));
        File::put($this->dump, "-- MySQL dump\nCREATE TABLE users (id int);\n");
    }

    protected function tearDown(): void
    {
        File::delete($this->dump);
        parent::tearDown();
    }

    private function exportReturning(?string $path): void
    {
        $this->mock(DatabaseExport::class, fn ($mock) => $mock->shouldReceive('fresh')->once()->andReturn($path));
    }

    private function admin(): User
    {
        return User::factory()->create(['role' => 'admin']);
    }

    public function test_a_guest_cannot_download_the_database(): void
    {
        $this->getJson('/api/v1/admin/database/backup')->assertUnauthorized();
    }

    public function test_only_admins_may_download_the_database(): void
    {
        Sanctum::actingAs(User::factory()->create(['role' => 'trader']));

        $this->getJson('/api/v1/admin/database/backup')->assertForbidden();
        $this->assertSame(0, ActivityLog::where('type', 'backup')->count());
    }

    public function test_an_admin_downloads_a_fresh_sql_dump(): void
    {
        $admin = $this->admin();
        $this->exportReturning($this->dump);
        Sanctum::actingAs($admin);

        $response = $this->get('/api/v1/admin/database/backup')->assertOk();

        $response->assertDownload('budget_tracker_testing.sql');
        $this->assertStringContainsString('CREATE TABLE users', $response->streamedContent());
        $this->assertSame($admin->id, ActivityLog::where('type', 'backup')->value('user_id'));
        $this->assertFalse(File::exists($this->dump), 'The dump is not left on the server after the download');
    }

    public function test_a_failed_export_says_so_instead_of_sending_a_broken_file(): void
    {
        $this->exportReturning(null);
        Sanctum::actingAs($this->admin());

        $this->getJson('/api/v1/admin/database/backup')
            ->assertStatus(500)
            ->assertJsonPath('message', 'The database export failed. Check that mysqldump is available on this server.');
        $this->assertSame(0, ActivityLog::where('type', 'backup')->count());
    }
}
